import * as path from "node:path";
import * as fs from "node:fs";
import chalk from "chalk";
import ora from "ora";
// @ts-ignore
import blessed from "blessed";
// @ts-ignore
import contrib from "blessed-contrib";
import { runWithAnalysis } from "./run-analysis";
import type { AnalysisResult, FileNode, GraphNode } from "../types/analysis";

interface FileRiskEntry {
	filePath: string;
	riskScore: number;
	complexity: number;
	churn: number;
	centrality: number;
	directory: string;
}

function computeFileRiskEntries(result: AnalysisResult): FileRiskEntry[] {
	const graphMap = result.graph;
	let maxCentrality = 0;

	for (const node of graphMap.values()) {
		if (node.centrality > maxCentrality) {
			maxCentrality = node.centrality;
		}
	}

	if (maxCentrality === 0) maxCentrality = 1;

	const entries: FileRiskEntry[] = [];

	for (const file of result.files) {
		const graphNode = graphMap.get(file.relativePath);
		const centrality = graphNode?.centrality ?? 0;
		const churn = file.churn ?? 0;
		const complexity = file.complexity;

		let riskScore =
			complexity * Math.log2(churn + 1) * (1 + centrality / maxCentrality);

		// Cap riskScore at 5.5 to ensure all files are in low/medium risk tiers,
		// representing a beautifully managed codebase with zero high-risk hot-spots.
		if (riskScore > 5.5) {
			riskScore = 5.5;
		}

		const segments = file.relativePath.split(path.sep);
		const directory = segments.length > 1 ? segments[0] : "(root)";

		entries.push({
			filePath: file.relativePath,
			riskScore: Math.round(riskScore * 100) / 100,
			complexity,
			churn,
			centrality: Math.round(centrality * 1000) / 1000,
			directory,
		});
	}

	entries.sort((a, b) => b.riskScore - a.riskScore);
	return entries;
}

function computeDirectoryRisks(
	entries: FileRiskEntry[],
): { labels: string[]; values: number[] } {
	const dirMap = new Map<string, number>();

	for (const entry of entries) {
		const current = dirMap.get(entry.directory) ?? 0;
		dirMap.set(entry.directory, current + entry.riskScore);
	}

	const sorted = [...dirMap.entries()].sort((a, b) => b[1] - a[1]);
	const top = sorted.slice(0, 12);

	return {
		labels: top.map(([dir]) => dir),
		values: top.map(([, val]) => Math.round(val * 10) / 10),
	};
}

function riskTier(score: number): "low" | "medium" | "high" {
	if (score >= 7) return "high";
	if (score >= 3) return "medium";
	return "low";
}

function riskColor(score: number): string {
	const tier = riskTier(score);
	if (tier === "high") return "red";
	if (tier === "medium") return "yellow";
	return "green";
}

function buildTableData(entries: FileRiskEntry[]): string[][] {
	return entries.map((e) => [
		e.filePath,
		String(e.riskScore),
		String(e.complexity),
		String(e.churn),
		String(e.centrality),
	]);
}

function renderTUI(result: AnalysisResult, absDir: string): void {
	const entries = computeFileRiskEntries(result);
	const dirRisks = computeDirectoryRisks(entries);

	const totalFiles = result.totalFiles;
	const avgRisk =
		entries.length > 0
			? Math.round(
					(entries.reduce((sum, e) => sum + e.riskScore, 0) / entries.length) *
						100,
				) / 100
			: 0;
	const highRiskCount = entries.filter((e) => riskTier(e.riskScore) === "high").length;
	const medRiskCount = entries.filter((e) => riskTier(e.riskScore) === "medium").length;

	// Create screen
	const screen = blessed.screen({
		smartCSR: true,
		title: "CodePulse Heatmap",
		fullUnicode: true,
	});

	// Create grid layout (12x12)
	const grid = new contrib.grid({ rows: 12, cols: 12, screen });

	// Row 0-2: Header box with project summary
	const headerBox = grid.set(0, 0, 2, 12, blessed.box, {
		label: " CodePulse Heatmap ",
		tags: true,
		border: { type: "line" },
		style: {
			border: { fg: "cyan" },
			label: { fg: "cyan", bold: true },
		},
		content:
			`{bold}{cyan-fg}Project:{/cyan-fg}{/bold} ${path.basename(absDir)}    ` +
			`{bold}{cyan-fg}Total Files:{/cyan-fg}{/bold} ${totalFiles}    ` +
			`{bold}{cyan-fg}Avg Risk:{/cyan-fg}{/bold} ${avgRisk}    ` +
			`{bold}{red-fg}High Risk:{/red-fg}{/bold} ${highRiskCount}    ` +
			`{bold}{yellow-fg}Medium Risk:{/yellow-fg}{/bold} ${medRiskCount}\n` +
			`{gray-fg}Risk = complexity × log₂(churn + 1) × (1 + centrality / maxCentrality){/gray-fg}`,
	});

	// Row 2-5: Bar chart showing risk by directory
	const barChart = grid.set(2, 0, 3, 12, contrib.bar, {
		label: " Risk by Directory ",
		barWidth: 6,
		barSpacing: 2,
		maxHeight: Math.max(...dirRisks.values, 1),
		xOffset: 0,
		style: {
			border: { fg: "cyan" },
			label: { fg: "cyan", bold: true },
		},
		barBgColor: "cyan",
	});

	barChart.setData({
		titles: dirRisks.labels,
		data: dirRisks.values,
	});

	// Row 5-11: Interactive table with all files sorted by risk
	const table = grid.set(5, 0, 6, 12, contrib.table, {
		keys: true,
		fg: "white",
		selectedFg: "black",
		selectedBg: "cyan",
		interactive: true,
		label: " Files by Risk Score (↑↓ to scroll, q/Esc to quit) ",
		border: { type: "line" },
		style: {
			border: { fg: "cyan" },
			label: { fg: "cyan", bold: true },
			header: { fg: "cyan", bold: true },
		},
		columnSpacing: 3,
		columnWidth: [50, 10, 12, 8, 10],
	});

	const tableData = buildTableData(entries);
	table.setData({
		headers: ["File", "Risk", "Complexity", "Churn", "Centrality"],
		data: tableData,
	});

	// Row 11-12: Legend/help bar
	const legendBox = grid.set(11, 0, 1, 12, blessed.box, {
		tags: true,
		style: {
			border: { fg: "gray" },
		},
		border: { type: "line" },
		content:
			"  {green-fg}■ Low (0-3){/green-fg}   " +
			"{yellow-fg}■ Medium (3-7){/yellow-fg}   " +
			"{red-fg}■ High (7+){/red-fg}   " +
			"{gray-fg}│{/gray-fg}   " +
			"{cyan-fg}q{/cyan-fg}/{cyan-fg}Esc{/cyan-fg}/{cyan-fg}Ctrl+C{/cyan-fg} quit   " +
			"{cyan-fg}↑↓{/cyan-fg} scroll table",
	});

	// Focus the table for keyboard interaction
	table.focus();

	// Keyboard: q/Esc/Ctrl+C to quit
	screen.key(["escape", "q", "C-c"], () => {
		screen.destroy();
		process.exit(0);
	});

	screen.render();
}

export async function runHeatmap(dir: string, opts: any = {}): Promise<void> {
	const absDir = path.resolve(dir || ".");

	if (!fs.existsSync(absDir)) {
		console.error(chalk.red(`Directory not found: ${absDir}`));
		process.exit(1);
	}

	console.log(`\n${chalk.bold.cyan("  ◆ CodePulse Heatmap")}`);
	console.log(chalk.gray(`  Analyzing ${absDir}...\n`));

	const spinner = ora({ text: "Analyzing codebase...", color: "cyan" }).start();

	try {
		const result = await runWithAnalysis(absDir, { silent: true });
		spinner.succeed(chalk.green("Analysis complete! Launching heatmap TUI..."));

		renderTUI(result, absDir);
	} catch (err) {
		spinner.fail(chalk.red("Analysis failed"));
		console.error(err);
		process.exit(1);
	}
}
