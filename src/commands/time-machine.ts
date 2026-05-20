import * as path from "node:path";
import chalk from "chalk";
import ora from "ora";
import { runTimeMachine } from "../analyzer/time-machine/engine";
import type { SamplingStrategy } from "../types/time-machine";
import { SYMBOLS } from "../utils/terminal";

const sym = {
	bullet: SYMBOLS.bullet,
	check: SYMBOLS.check,
	arrow: SYMBOLS.line === "-" ? "->" : "→",
	line: SYMBOLS.line,
};

/**
 * CLI handler for `codepulse time-machine [dir]`.
 */
export async function runTimeMachineCommand(
	dir = ".",
	opts: {
		commits?: string;
		strategy?: string;
		interval?: string;
		since?: string;
		json?: boolean;
	} = {},
): Promise<void> {
	const absDir = path.resolve(dir);

	const strategy = resolveStrategy(opts);
	const spinner = ora("Scanning git history...").start();

	try {
		const result = await runTimeMachine({
			dir: absDir,
			strategy,
			since: opts.since,
			onProgress: (current, total, sha) => {
				spinner.text = `Processing commit ${current}/${total} [${sha.slice(0, 7)}]`;
			},
		});

		spinner.stop();

		if (result.snapshots.length === 0) {
			console.log(
				chalk.yellow("\n  No commits found. Is this a git repository?\n"),
			);
			return;
		}

		if (opts.json) {
			console.log(JSON.stringify(result, null, 2));
			return;
		}

		printTimeMachineSummary(result);
	} catch (err) {
		spinner.fail("Time Machine analysis failed");
		console.error(err);
	}
}

function resolveStrategy(opts: {
	commits?: string;
	strategy?: string;
	interval?: string;
}): SamplingStrategy {
	const strategyType = opts.strategy ?? "max-points";

	switch (strategyType) {
		case "every-nth":
			return {
				type: "every-nth",
				n: Number.parseInt(opts.commits ?? "10", 10),
			};
		case "interval":
			return {
				type: "date-interval",
				interval: (opts.interval as "daily" | "weekly" | "monthly") ?? "weekly",
			};
		case "tag-only":
			return { type: "tag-only" };
		default:
			return {
				type: "max-points",
				count: Number.parseInt(opts.commits ?? "30", 10),
			};
	}
}

function printTimeMachineSummary(result: any): void {
	const { snapshots, totalCommitsScanned, totalParseOperations, cacheHits } =
		result;

	console.log(`\n${chalk.bold.cyan(`  ${sym.line.repeat(52)}`)}`);
	console.log(chalk.bold.white("  Dependency Graph Time Machine"));
	console.log(`${chalk.cyan(`  ${sym.line.repeat(52)}`)}\n`);

	console.log(
		`  ${chalk.gray("Commits scanned:")}  ${chalk.white(totalCommitsScanned)}`,
	);
	console.log(
		`  ${chalk.gray("Snapshots taken:")}  ${chalk.white(snapshots.length)}`,
	);
	console.log(
		`  ${chalk.gray("AST parses:")}       ${chalk.white(totalParseOperations)}`,
	);
	console.log(`  ${chalk.gray("Cache hits:")}       ${chalk.green(cacheHits)}`);

	const efficiency =
		totalParseOperations + cacheHits > 0
			? Math.round((cacheHits / (totalParseOperations + cacheHits)) * 100)
			: 0;
	console.log(
		`  ${chalk.gray("Cache efficiency:")} ${chalk.green(`${efficiency}%`)}\n`,
	);

	// Show timeline summary
	console.log(chalk.bold.white("  Timeline:"));
	const first = snapshots[0];
	const last = snapshots[snapshots.length - 1];

	if (first && last) {
		console.log(
			`  ${chalk.gray(formatDate(first.date))} ${sym.arrow} ${chalk.gray(formatDate(last.date))}`,
		);
		console.log(
			`  ${chalk.gray("Files:")} ${first.stats.files} ${sym.arrow} ${last.stats.files}`,
		);
		console.log(
			`  ${chalk.gray("Lines:")} ${first.stats.totalLines} ${sym.arrow} ${last.stats.totalLines}`,
		);
		console.log(
			`  ${chalk.gray("Avg Complexity:")} ${first.stats.avgComplexity} ${sym.arrow} ${last.stats.avgComplexity}`,
		);

		const edgesDelta = last.graph.edges.length - first.graph.edges.length;
		const sign = edgesDelta >= 0 ? "+" : "";
		console.log(
			`  ${chalk.gray("Dependencies:")} ${first.graph.edges.length} ${sym.arrow} ${last.graph.edges.length} (${chalk[edgesDelta > 0 ? "red" : "green"](`${sign}${edgesDelta}`)})`,
		);

		// V2: Health Evolution
		console.log(`\n  ${chalk.bold.white("Evolution Insights (v2):")}`);
		const healthDelta = (last.stats.healthScore || 0) - (first.stats.healthScore || 0);
		console.log(
			`  ${chalk.gray("Health Score:")}  ${first.stats.healthScore} ${sym.arrow} ${last.stats.healthScore} (${healthDelta >= 0 ? chalk.green(`+${healthDelta}`) : chalk.red(healthDelta)})`,
		);

		// V2: Regression Archaeology
		const peaks = snapshots.filter((s: any, i: number) => {
			if (i === 0) return false;
			return s.stats.avgComplexity > snapshots[i-1].stats.avgComplexity * 1.2;
		});
		if (peaks.length > 0) {
			console.log(`  ${chalk.gray("Regressions:")}   Detected ${chalk.red(peaks.length)} major complexity spikes.`);
			peaks.slice(0, 2).forEach((p: any) => {
				console.log(`    ${chalk.red("!")} ${p.sha.slice(0, 7)}: ${p.message.slice(0, 40)}...`);
			});
		}

		// V2: Hotspot Evolution
		const persistentHotspots = last.stats.hotspots?.filter((h: string) => first.stats.hotspots?.includes(h)) || [];
		if (persistentHotspots.length > 0) {
			console.log(`  ${chalk.gray("Legacy Rot:")}    ${chalk.yellow(persistentHotspots.length)} persistent hotspots across the timeline.`);
		}

		// V2: Risky Module Forecasting
		const slope = (last.stats.avgComplexity - first.stats.avgComplexity) / snapshots.length;
		const forecast = last.stats.avgComplexity + (slope * 5); // Forecast 5 snapshots ahead
		console.log(`\n  ${chalk.bold.magenta("Risky Module Forecasting:")}`);
		console.log(`  ${chalk.gray("Trend:")}          ${slope > 0 ? chalk.red("Degrading") : chalk.green("Improving")}`);
		console.log(`  ${chalk.gray("Projected Cplx:")} ${chalk.white(forecast.toFixed(1))} (in next 3 months)`);
		
		if (slope > 0.1) {
			console.log(`  ${chalk.bgRed.white(" WARNING ")} ${chalk.red("Architectural drift detected. Refactoring recommended soon.")}`);
		}
	}

	console.log(
		`\n  ${chalk.green(sym.check)} Snapshots saved to ${chalk.cyan(".codepulse-cache/snapshots/")}\n`,
	);
}

function formatDate(iso: string): string {
	try {
		return new Date(iso).toLocaleDateString("en-US", {
			year: "numeric",
			month: "short",
			day: "numeric",
		});
	} catch {
		return iso.slice(0, 10);
	}
}
