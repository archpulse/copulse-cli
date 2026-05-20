import type { AnalysisResult, GraphNode } from "../types/analysis";
import { calculateHealthScore } from "./stats";

/**
 * Build the standard health stats object from an AnalysisResult.
 * Used by diff, watch, scan, badge, and other commands that need
 * to compute the health score.
 */
export function buildHealthStats(result: AnalysisResult) {
	return {
		vulnerabilities: result.issues.filter(
			(i) => i.type === "vulnerability",
		).length,
		deadExports: result.deadExports.length,
		godFiles: result.godFiles.length,
		criticalFiles: result.criticalFiles.length,
		circularDependencies: result.circularDependencies.length,
		hotspots: result.hotspots,
		avgComplexity: result.avgComplexity,
	};
}

/**
 * Convenience wrapper: builds health stats then computes the score.
 * Eliminates the duplicated `computeHealthScore` pattern in diff.ts, watch.ts, etc.
 */
export function computeHealthScore(result: AnalysisResult): number {
	return calculateHealthScore(buildHealthStats(result), result);
}

/**
 * Serialize a GraphNode to a plain JSON-friendly object.
 * Eliminates the duplicated anonymous mapper in diff.ts and stats.ts.
 */
export function serializeGraphNode(node: GraphNode) {
	return {
		id: node.id,
		centrality: node.centrality,
		inDegree: node.inDegree,
		outDegree: node.outDegree,
	};
}
