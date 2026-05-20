import type { AnalysisResult } from "../types/analysis";

export function buildStats(result: AnalysisResult) {
	const top10Complex = [...result.files]
		.sort((a, b) => b.complexity - a.complexity)
		.slice(0, 10)
		.map((f) => ({
			path: f.relativePath,
			complexity: f.complexity,
			lines: f.lines,
		}));

	const vulnerabilities = result.issues.filter(
		(i) => i.type === "vulnerability",
	);

	const treemapData = result.files.map((f) => ({
		name: f.relativePath,
		value: f.lines,
		complexity: f.complexity,
		churn: f.churn || 0,
		isGod: f.isGodFile,
	}));

	const confidenceScore = calculateConfidenceScore(result);

	return {
		totalFiles: result.totalFiles,
		totalLines: result.totalLines,
		avgComplexity: Math.round(result.avgComplexity * 10) / 10,
		deadExports: result.deadExports.length,
		godFiles: result.godFiles.length,
		criticalFiles: result.criticalFiles.length,
		vulnerabilities: vulnerabilities.length,
		hotspots: result.hotspots,
		confidenceScore,
		treemapData,
		top10Complex,
		deadExportsList: result.deadExports,
		godFilesList: result.godFiles.map((f) => ({
			path: f.relativePath,
			lines: f.lines,
			imports: f.imports.length,
			complexity: f.complexity,
		})),
		vulnerabilitiesList: vulnerabilities.map((v) => ({
			file: v.file,
			line: v.line,
			message: v.message,
			suggestion: v.suggestion,
		})),
		graphData: {
			nodes: result.files.map((f) => ({
				id: f.path,
				name: f.relativePath.split("/").pop(),
				fullPath: f.relativePath,
				complexity: f.complexity,
				isCritical: result.graph.get(f.path)?.isCritical || false,
				isGod: f.isGodFile,
			})),
			links: result.edges.map((e) => ({ source: e.from, target: e.to })),
		},
	};
}

export function calculateConfidenceScore(result: AnalysisResult): number {
	const totalLines = result.totalLines || 0;
	const totalFiles = result.totalFiles || 0;
	const unparsedCount = result.unparsedFiles?.length || 0;
	const avgComplexity = result.avgComplexity || 1;
	
	// ASYMPTOTIC CEILING: 100% confidence is an engineering lie. 
	// We start at 98% to account for inherent static analysis blind spots.
	let confidence = 98;

	// 1. Data Sufficiency (Small Project Penalty)
	if (totalLines < 1000) confidence -= 25;
	else if (totalLines < 3000) confidence -= 10;

	// 2. Assessment Difficulty (Large Project Decay)
	if (totalLines > 50000) {
		const overage = (totalLines - 50000) / 10000; 
		confidence -= Math.min(30, overage * 2);
	}

	// 3. Unknowns (Unparsed Files)
	if (totalFiles > 0) {
		const unparsedRatio = unparsedCount / totalFiles;
		confidence -= (unparsedRatio * 100); // Massive penalty for files we can't read
	}

	// 4. Complexity Uncertainty
	// High complexity makes static analysis less reliable (branch explosion, dynamic patterns)
	if (avgComplexity > 4.0) {
		confidence -= Math.min(15, (avgComplexity - 4.0) * 5);
	}
	
	// 5. Tooling Limitations (Dynamic Patterns)
	// If we detect many dynamic imports or complex patterns (placeholder logic)
	// we would penalize here.

	return Math.max(5, Math.min(98, Math.round(confidence)));
}

// ─── Internal helpers for health score computation ─────────────────────

function countIssues(result: AnalysisResult, type: string, severity?: string): number {
	return result.issues.filter(i => i.type === type && (!severity || i.severity === severity)).length;
}

interface PenaltyResult {
	penalty: number;
	caps: number[];
}

function computeSecurityPenalty(result: AnalysisResult): PenaltyResult {
	const vError = countIssues(result, "vulnerability", "error");
	const vWarn = countIssues(result, "vulnerability", "warning");
	const dvError = countIssues(result, "dependency-vulnerability", "error");
	const dvWarn = countIssues(result, "dependency-vulnerability", "warning");

	const penalty = vError * 25 + vWarn * 10 + dvError * 15 + dvWarn * 5;
	const caps: number[] = [];

	if (vError > 0) caps.push(59);
	if (vError > 2) caps.push(39);
	if (dvError > 1) caps.push(79);

	return { penalty, caps };
}

function computeArchitecturePenalty(
	stats: any,
	result: AnalysisResult,
	totalFiles: number,
): PenaltyResult {
	const circularCycles = result.circularDependencies?.length || 0;
	const archViolations = countIssues(result, "architecture-violation");
	const godFiles = stats.godFiles || 0;
	const criticalFiles = stats.criticalFiles || 0;

	const penalty = circularCycles * 10 + archViolations * 8 + godFiles * 12 + criticalFiles * 3;
	const caps: number[] = [];

	if (circularCycles > 0) caps.push(79);
	if (circularCycles > 3) caps.push(59);
	if ((godFiles / totalFiles) > 0.05) caps.push(69);

	return { penalty, caps };
}

function computeQualityPenalty(result: AnalysisResult, kloc: number): PenaltyResult {
	const highCompError = countIssues(result, "high-complexity", "error");
	const highCompWarn = countIssues(result, "high-complexity", "warning");
	const duplication = countIssues(result, "duplication");
	const avgComplexity = result.avgComplexity || 1;

	// Total "Quality Debt" points
	// Errors are significant (5pts), warnings are informational (1.5pts)
	const qualityDebtPoints = (highCompError * 5) + (highCompWarn * 1.5) + (duplication * 4);

	// Normalize by KLOC for fair scaling across project sizes.
	// A 14K-line project with 20 warnings shouldn't be penalized as harshly
	// as a 2K-line project with the same count.
	let penalty = qualityDebtPoints / (kloc || 1);

	// Average Complexity: Absolute metric.
	// If avg > 3.5, it's a structural warning regardless of project size.
	// Threshold raised from 3.0 — values in the 3.0-3.5 range are normal for
	// projects with any non-trivial logic (parsers, analyzers, etc.).
	if (avgComplexity > 3.5) {
		penalty += Math.pow(avgComplexity - 3.5, 1.5) * 8;
	}

	// Harmonized Complexity Caps
	const caps: number[] = [];
	if (avgComplexity > 5.0 || highCompError > 8) caps.push(79);
	if (avgComplexity > 7.0 || highCompError > 20) caps.push(59);

	return { penalty, caps };
}

function computeMaintainabilityPenalty(
	stats: any,
	result: AnalysisResult,
	kloc: number,
): PenaltyResult {
	const deadExports = stats.deadExports || 0;
	const hotspots = result.hotspots?.length || 0;
	const linterIssues = countIssues(result, "linter");

	// Dead exports: minor penalty, they're cleanup tasks not critical issues.
	// Hotspots: diminishing returns — first few matter most.
	// sqrt(n) * 5 gives: 1→5, 2→7, 4→10, 9→15 (vs old linear 1→10, 2→20)
	const linterDensity = linterIssues / (kloc || 1);
	const penalty = deadExports * 0.5 + Math.sqrt(hotspots) * 5 + Math.min(linterDensity * 3, 15);

	const caps: number[] = [];
	if (hotspots > 4) caps.push(79); // 5+ hotspots is a concern
	if (hotspots > 8) caps.push(59); // 9+ hotspots is unhealthy
	if (deadExports > 20) caps.push(85); // Too much dead code ruins any chance of 90+

	return { penalty, caps };
}

// ─── Public API ────────────────────────────────────────────────────────

export function calculateHealthScore(
	stats: any,
	result: AnalysisResult,
): number {
	const totalFiles = result.totalFiles || 1;
	const kloc = (result.totalLines || 1) / 1000;

	const security = computeSecurityPenalty(result);
	const architecture = computeArchitecturePenalty(stats, result, totalFiles);
	const quality = computeQualityPenalty(result, kloc);
	const maintainability = computeMaintainabilityPenalty(stats, result, kloc);

	const totalPenalty = security.penalty + architecture.penalty + quality.penalty + maintainability.penalty;
	const allCaps = [100, ...security.caps, ...architecture.caps, ...quality.caps, ...maintainability.caps];
	const maxAllowedScore = Math.min(...allCaps);

	// 5. NO SCALE TAX (Moved to Confidence Metric)

	return Math.max(0, Math.min(maxAllowedScore, Math.round(100 - totalPenalty)));
}
