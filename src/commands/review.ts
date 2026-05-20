import * as fs from "node:fs";
import * as path from "node:path";
import chalk from "chalk";
import ora from "ora";
import { runWithAnalysis } from "./run-analysis";
import { runPrRisk } from "./pr-risk";
import { runVerify } from "./verify";

export async function runReview(dir: string = ".", options: { json?: boolean, github?: boolean } = {}) {
	const absDir = path.resolve(dir);
	const spinner = ora("🔍 Performing Comprehensive CI Review...").start();

	try {
		// 1. Analyze
		const result = await runWithAnalysis(absDir, { silent: true });
		
		// 2. Get PR Risk
		// We'll simulate runPrRisk but capture its logic for the report
		const changedFiles = await getChangedFiles(absDir);
		
		// 3. Check for Critical Failures
		const criticalIssues = result.issues.filter(i => i.severity === "error");
		const godFilesAdded = result.godFiles.filter(gf => changedFiles.includes(path.relative(absDir, gf.path)));

		let report = `# 🩺 CodePulse Architectural Review\n\n`;
		
		if (criticalIssues.length > 0 || godFilesAdded.length > 0) {
			report += `## ❌ Review Failed\n`;
			report += `Critical issues found that may degrade architectural health.\n\n`;
		} else {
			report += `## ✅ Review Passed\n`;
			report += `No critical architectural regressions detected.\n\n`;
		}

		report += `### 📊 Summary\n`;
		report += `- **Health Score**: ${calculateScore(result)}/100\n`;
		report += `- **Critical Issues**: ${criticalIssues.length}\n`;
		report += `- **New God Files**: ${godFilesAdded.length}\n`;
		report += `- **Files Changed**: ${changedFiles.length}\n\n`;

		if (changedFiles.length > 0) {
			report += `### ⚡ Impact Analysis\n`;
			for (const file of changedFiles.slice(0, 5)) {
				const node = result.graph.get(path.resolve(absDir, file));
				const impact = node ? ((node.centrality / result.totalFiles) * 100).toFixed(1) : "0";
				report += `- \`${file}\`: Impact Score **${impact}**\n`;
			}
			if (changedFiles.length > 5) report += `- ... and ${changedFiles.length - 5} more files.\n`;
		}

		spinner.succeed("Review complete!");

		if (options.github) {
			await postToGitHub(report);
		} else {
			console.log("\n" + report);
		}

		if (criticalIssues.length > 0 && process.env.CI && process.env.FAIL_ON_CRITICAL !== "false") {
			process.exit(1);
		}
	} catch (error: any) {
		spinner.fail("Review failed");
		console.error(error);
		process.exit(1);
	}
}

function calculateScore(result: any): number {
	// Simple score logic for the report
	let score = 100;
	score -= result.issues.length * 2;
	score -= result.godFiles.length * 10;
	return Math.max(0, Math.min(100, score));
}

async function getChangedFiles(dir: string): Promise<string[]> {
	const { execSync } = require("node:child_process");
	try {
		const output = execSync("git diff --name-only HEAD^ HEAD", { cwd: dir }).toString();
		return output.split("\n").filter(f => f.trim() && fs.existsSync(path.join(dir, f)));
	} catch {
		return [];
	}
}

async function postToGitHub(body: string) {
	const token = process.env.GITHUB_TOKEN;
	const eventPath = process.env.GITHUB_EVENT_PATH;
	if (!token || !eventPath) {
		console.log(chalk.yellow("  ! GITHUB_TOKEN or GITHUB_EVENT_PATH missing. Skipping PR comment."));
		return;
	}

	try {
		const event = JSON.parse(fs.readFileSync(eventPath, "utf-8"));
		const prNumber = event.pull_request?.number;
		const repo = process.env.GITHUB_REPOSITORY;

		if (!prNumber || !repo) return;

		const { Octokit } = require("@octokit/rest");
		const octokit = new Octokit({ auth: token });
		const [owner, repoName] = repo.split("/");

		await octokit.issues.createComment({
			owner,
			repo: repoName,
			issue_number: prNumber,
			body,
		});
		console.log(chalk.green("  ✓ Posted review to GitHub PR."));
	} catch (error: any) {
		console.log(chalk.red(`  ✗ Failed to post to GitHub: ${error.message}`));
	}
}
