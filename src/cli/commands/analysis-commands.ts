import * as path from "node:path";
import chalk from "chalk";
import { Command } from "commander";
import ora from "ora";
import { runWithAnalysis } from "../../commands/run-analysis";
import { generateReport } from "../../reporter/html";
import { calculateHealthScore, calculateConfidenceScore } from "../../reporter/stats";
import { computeHealthScore, buildHealthStats } from "../../reporter/health";
import {
	generateBadge,
	printDeadCode,
	printStats,
	runCoupling,
	runDiff,
	runHeatmap,
	runHealthTrend,
	saveBadge,
} from "../../commands";
import { t } from "../../utils/i18n";

/**
 * Register analysis-focused commands (scan is handled separately in program.ts).
 */
export function registerAnalysisCommands(program: Command) {
	program
		.command("audit [dir]")
		.description("Perform a deep architectural audit and generate AUDIT.md")
		.action((dir = ".", opts) => {
			const { runAudit } = require("../../commands");
			return runAudit(dir, opts);
		});

	program
		.command("synth [dir]")
		.description("Generate a synthetic stress test plan for critical modules")
		.action((dir = ".", opts) => {
			const { runSynth } = require("../../commands");
			return runSynth(dir, opts);
		});

	program
		.command("review [dir]")
		.description("Perform architectural PR review and post to GitHub")
		.option("--github", "Post review as a PR comment")
		.action((dir = ".", opts) => {
			const { runReview } = require("../../commands");
			return runReview(dir, opts);
		});

	program
		.command("detect-reward-hacking [dir]")
		.description("Detect AI cheating patterns (benchmark hacks, validation bypasses)")
		.action((dir = ".") => {
			const { runDetectRewardHacking } = require("../../commands");
			return runDetectRewardHacking(dir);
		});

	program
		.command("verify [dir]")
		.description("Run deep project verification (build, typecheck, lint, impacted tests)")
		.action(async (dir) => {
			const { runVerify } = require("../../commands");
			await runVerify(dir || ".");
		});

	program
		.command("ghost <file>")
		.description("Predict the architectural blast radius of changes to a file")
		.option("--dir <dir>", "Project directory", ".")
		.action((file, opts) => {
			const { runGhost } = require("../../commands");
			return runGhost(file, opts);
		});

	program
		.command("watch [dir]")
		.description(t("cli.cmd.watch"))
		.option("-d, --debug", "Show detailed issues list in the dashboard")
		.option(
			"--strict",
			"Strict mode: lower complexity thresholds and treat warnings as errors",
		)
		.action((dir = ".", opts) => {
			const { runWatch } = require("../../commands");
			return runWatch(dir, opts);
		});

	program
		.command("stats [dir]")
		.description(t("cli.cmd.stats"))
		.option("--json", "Output as JSON")
		.action(async (dir = ".", opts) => {
			const absDir = path.resolve(dir);
			const spinner = ora("Analyzing...").start();
			try {
				const result = await runWithAnalysis(absDir);
				spinner.stop();
				if (opts.json) {
					console.log(
						JSON.stringify(
							{
								totalFiles: result.totalFiles,
								totalLines: result.totalLines,
								avgComplexity: result.avgComplexity,
								issues: result.issues.length,
								errors: result.issues.filter((i) => i.severity === "error")
									.length,
								warnings: result.issues.filter((i) => i.severity === "warning")
									.length,
							},
							null,
							2,
						),
					);
				} else {
					printStats(result, absDir);
				}
			} catch (err) {
				spinner.fail("Failed");
				console.error(err);
			}
		});

	program
		.command("diff <branch>")
		.description(t("cli.cmd.diff"))
		.option("--json", "Output as JSON for CI")
		.option("--threshold <number>", "Fail if score drops more than N points")
		.action((branch, opts) => runDiff(branch, opts));

	program
		.command("heatmap [dir]")
		.description(t("cli.cmd.heatmap"))
		.action((dir = ".", opts) => runHeatmap(dir, opts));

	program
		.command("health-trend [dir]")
		.description(t("cli.cmd.health_trend"))
		.option("--json", "Output as JSON")
		.option("--since <date>", "Only show data after this date")
		.action((dir = ".", opts) => runHealthTrend(dir, opts));
}

/**
 * Register report-focused commands (dead, graph, badge).
 */
export function registerReportCommands(program: Command) {
	program
		.command("dead [dir]")
		.description(t("cli.cmd.dead"))
		.option("--json", "Output as JSON")
		.action(async (dir = ".", opts) => {
			const absDir = path.resolve(dir);
			const spinner = ora("Detecting dead code...").start();
			try {
				const result = await runWithAnalysis(absDir);
				spinner.stop();
				if (opts.json) {
					const dead = result.issues.filter((i) => i.type === "dead-export");
					console.log(JSON.stringify(dead, null, 2));
				} else {
					printDeadCode(result);
				}
			} catch (err) {
				spinner.fail("Failed");
				console.error(err);
			}
		});

	program
		.command("graph [dir]")
		.description(t("cli.cmd.graph"))
		.action(async (dir = ".") => {
			const absDir = path.resolve(dir);
			const spinner = ora("Building graph...").start();
			try {
				const result = await runWithAnalysis(absDir);
				const reportPath = generateReport(result, absDir);
				spinner.succeed(chalk.green("Graph saved!"));
				console.log(`  ${chalk.cyan(path.join(reportPath, "graph.svg"))}\n`);
			} catch (err) {
				spinner.fail("Failed");
				console.error(err);
			}
		});

	program
		.command("badge [dir]")
		.description(t("cli.cmd.badge"))
		.action(async (dir = ".") => {
			const absDir = path.resolve(dir);
			try {
				const result = await runWithAnalysis(absDir);
				const score = computeHealthScore(result);
				const confidence = calculateConfidenceScore(result);
				const badgeSvg = generateBadge(result, score);
				const badgePath = saveBadge(badgeSvg, absDir);
				console.log(chalk.green(`\n  ✓ Badge generated: ${badgePath}`));
				console.log(chalk.gray(`    Health: ${score}/100 | Confidence: ${confidence}%\n`));
			} catch (err) {
				console.error(chalk.red("Failed to generate badge"), err);
			}
		});
}
