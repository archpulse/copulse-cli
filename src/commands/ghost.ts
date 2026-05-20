import * as path from "node:path";
import chalk from "chalk";
import ora from "ora";
import { runWithAnalysis } from "./run-analysis";

export async function runGhost(file: string, opts: any = {}) {
	const absDir = path.resolve(opts.dir || ".");
	const targetFile = path.relative(absDir, path.resolve(file));
	
	const spinner = ora(chalk.blue(`Calculating Ghost Impact for ${chalk.bold(targetFile)}...`)).start();

	try {
		const result = await runWithAnalysis(absDir, { silent: true });
		const graph = result.graph;
		
		const absPath = path.resolve(absDir, targetFile);
		const node = graph.get(absPath);
		if (!node) {
			spinner.fail(chalk.red(`File not found in project graph: ${targetFile}`));
			return;
		}

		spinner.succeed(chalk.blue("Ghost Impact Analysis Complete"));

		console.log("\n" + chalk.bold.white(` Blast Radius: ${chalk.cyan(targetFile)}`));
		console.log(chalk.gray("─".repeat(50)));

		// Find dependents (nodes that import this file) using edges
		const dependents = result.edges.filter(e => e.to === node.id || e.to === targetFile);
		
		if (dependents.length === 0) {
			console.log(chalk.green("   No direct dependents. This file is an 'Island' or an entry point."));
		} else {
			console.log(chalk.yellow(`  ️  Changes to this file directly impact ${dependents.length} modules:`));
			dependents.forEach(e => {
				console.log(`    ${chalk.red("➔")} ${chalk.white(path.relative(absDir, e.from))}`);
			});
		}

		// Calculate recursive impact
		const recursiveImpact = new Set<string>();
		function collectRecursive(id: string) {
			result.edges.forEach(e => {
				if (e.to === id && !recursiveImpact.has(e.from)) {
					recursiveImpact.add(e.from);
					collectRecursive(e.from);
				}
			});
		}
		collectRecursive(node.id);

		console.log(chalk.gray("─".repeat(50)));
		console.log(`${chalk.white("Total Project Impact:")} ${recursiveImpact.size} / ${result.totalFiles} files (${((recursiveImpact.size / result.totalFiles) * 100).toFixed(1)}%)`);
		
		if (recursiveImpact.size > result.totalFiles * 0.3) {
			console.log(chalk.bold.red("\n  ️  WARNING: HIGH BLAST RADIUS. This is a Core Architectural Node."));
		}

		console.log("");

	} catch (error: any) {
		spinner.fail(chalk.red(`Ghost Analysis failed: ${error.message}`));
	}
}
