import * as https from "node:https";
import * as http from "node:http";
import * as url from "node:url";
import { execSync } from "node:child_process";
import * as path from "node:path";
import type { AnalysisResult } from "../types/analysis";
import type { ProjectConfig } from "../types/config";

interface GitInfo {
	branch: string;
	commitHash: string;
	author: string;
	message: string;
}

function getGitInfo(dir: string): GitInfo {
	try {
		const branch = execSync("git rev-parse --abbrev-ref HEAD", { cwd: dir, encoding: "utf-8" }).trim();
		const commitHash = execSync("git rev-parse --short HEAD", { cwd: dir, encoding: "utf-8" }).trim();
		const author = execSync("git log -1 --format=%an", { cwd: dir, encoding: "utf-8" }).trim();
		const message = execSync("git log -1 --format=%s", { cwd: dir, encoding: "utf-8" }).trim();
		return { branch, commitHash, author, message };
	} catch {
		return {
			branch: "unknown",
			commitHash: "no-git",
			author: "system",
			message: "No git commits found or not a git repository",
		};
	}
}

function isPlaceholder(urlStr: string): boolean {
	if (!urlStr) return true;
	const normalized = urlStr.toLowerCase();
	return (
		normalized.includes("xxxxxxxxxxxxxxxxxxxxxxxx") ||
		normalized.includes("your_") ||
		normalized.includes("insert_") ||
		normalized.includes("t00000000/b00000000") ||
		normalized.includes("000000000000000000") ||
		normalized.includes("0000000000:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa") ||
		urlStr.trim() === ""
	);
}

function formatHttpError(statusCode: number | undefined, body: string): string {
	const codeStr = statusCode ? `HTTP ${statusCode}` : "HTTP Error";
	if (!body) return `${codeStr}: No response body`;
	try {
		const parsed = JSON.parse(body);
		const msg = parsed.message || parsed.error || parsed.msg || JSON.stringify(parsed);
		return `${codeStr} (${msg})`;
	} catch {
		const clean = body.replace(/\s+/g, " ").trim();
		return `${codeStr}: ${clean.length > 50 ? clean.substring(0, 47) + "..." : clean}`;
	}
}

function cleanErrorMessage(err: unknown): string {
	const msg = err instanceof Error ? err.message : String(err);
	const clean = msg.replace(/\s+/g, " ").trim();
	return clean.length > 70 ? clean.substring(0, 67) + "..." : clean;
}

function postRequest(webhookUrl: string, payload: any): Promise<void> {
	return new Promise((resolve, reject) => {
		try {
			const parsedUrl = new URL(webhookUrl);
			const isHttps = parsedUrl.protocol === "https:";
			const client = isHttps ? https : http;
			const data = JSON.stringify(payload);
			const options = {
				hostname: parsedUrl.hostname,
				port: parsedUrl.port || (isHttps ? 443 : 80),
				path: parsedUrl.pathname + parsedUrl.search,
				method: "POST",
				headers: {
					"Content-Type": "application/json",
					"Content-Length": Buffer.byteLength(data),
				},
			};

			const req = client.request(options, (res) => {
				let body = "";
				res.on("data", (chunk) => {
					body += chunk;
				});
				res.on("end", () => {
					if (res.statusCode && res.statusCode >= 200 && res.statusCode < 300) {
						resolve();
					} else {
						reject(new Error(formatHttpError(res.statusCode, body)));
					}
				});
			});

			req.on("error", (err) => {
				reject(err);
			});

			req.write(data);
			req.end();
		} catch (err) {
			reject(err);
		}
	});
}

// ─── Webhook context ─────────────────────────────────────────────────

interface WebhookContext {
	projectName: string;
	gitInfo: GitInfo;
	score: number;
	threshold: number;
	risksText: string;
}

function buildWebhookContext(
	dir: string,
	result: AnalysisResult,
	score: number,
	threshold: number,
): WebhookContext {
	const gitInfo = getGitInfo(dir);
	const projectName = path.basename(dir);

	const risksText = `• 🏛️️ God Files: ${result.godFiles.length}
•  Circular Dependencies: ${result.circularDependencies.length}
•  Critical Central Nodes: ${result.criticalFiles.length}
•  Dead Exports: ${result.deadExports.length}
•  Complexity Hotspots: ${result.hotspots.length}`;

	return { projectName, gitInfo, score, threshold, risksText };
}

// ─── Individual delivery functions ───────────────────────────────────

async function deliverSlack(webhookUrl: string, ctx: WebhookContext): Promise<string> {
	if (isPlaceholder(webhookUrl)) {
		return " Slack webhook skipped: Placeholder URL detected";
	}

	try {
		const payload = {
			blocks: [
				{
					type: "header",
					text: {
						type: "plain_text",
						text: " CodePulse: Architectural Drift Detected!",
						emoji: true,
					},
				},
				{
					type: "section",
					text: {
						type: "mrkdwn",
						text: `*Project:* \`${ctx.projectName}\`\n*Branch:* \`${ctx.gitInfo.branch}\` | *Commit:* \`${ctx.gitInfo.commitHash}\` by *${ctx.gitInfo.author}*\n*Message:* _${ctx.gitInfo.message}_`,
					},
				},
				{
					type: "section",
					text: {
						type: "mrkdwn",
						text: `*Health Score:* \`${ctx.score}/100\` (Threshold: \`${ctx.threshold}%\`) `,
					},
				},
				{ type: "divider" },
				{
					type: "section",
					text: {
						type: "mrkdwn",
						text: `*Architectural Risks Detected:*\n${ctx.risksText}`,
					},
				},
			],
		};
		await postRequest(webhookUrl, payload);
		return "✓ Slack webhook alert successfully sent!";
	} catch (err) {
		return `✗ Slack webhook failed: ${cleanErrorMessage(err)}`;
	}
}

async function deliverDiscord(webhookUrl: string, ctx: WebhookContext): Promise<string> {
	if (isPlaceholder(webhookUrl)) {
		return " Discord webhook skipped: Placeholder URL detected";
	}

	try {
		const payload = {
			embeds: [
				{
					title: " Architectural Drift Alert — Health Score Low",
					description: `**Commit:** \`${ctx.gitInfo.commitHash}\` by **${ctx.gitInfo.author}**\n**Message:** "${ctx.gitInfo.message}"`,
					color: 15158332, // Red: #e74c3c
					fields: [
						{ name: "Project", value: ctx.projectName, inline: true },
						{ name: "Branch", value: ctx.gitInfo.branch, inline: true },
						{ name: "Health Score", value: `**${ctx.score}/100** (Threshold: ${ctx.threshold}%)`, inline: false },
						{ name: "Architectural Risks", value: ctx.risksText, inline: false },
					],
					timestamp: new Date().toISOString(),
					footer: {
						text: "CodePulse Continuous Architectural Intelligence",
					},
				},
			],
		};
		await postRequest(webhookUrl, payload);
		return "✓ Discord webhook alert successfully sent!";
	} catch (err) {
		return `✗ Discord webhook failed: ${cleanErrorMessage(err)}`;
	}
}

function escapeTelegramMarkdown(text: string): string {
	return text.replace(/[_*[\]()~`>#+-=|{}.!]/g, "\\$&");
}

async function deliverTelegram(
	token: string,
	chatId: string,
	ctx: WebhookContext,
): Promise<string> {
	if (isPlaceholder(token) || isPlaceholder(chatId)) {
		return " Telegram webhook skipped: Placeholder credentials detected";
	}

	try {
		const telegramUrl = `https://api.telegram.org/bot${token}/sendMessage`;
		const escapedProject = escapeTelegramMarkdown(ctx.projectName);
		const escapedAuthor = escapeTelegramMarkdown(ctx.gitInfo.author);
		const escapedMsg = escapeTelegramMarkdown(ctx.gitInfo.message);
		const escapedRisks = escapeTelegramMarkdown(ctx.risksText);

		const text = `* CodePulse: Architectural Drift Detected\\!*

*Project:* \`${escapedProject}\`
*Branch:* \`${ctx.gitInfo.branch}\`
*Commit:* \`${ctx.gitInfo.commitHash}\` by *${escapedAuthor}*
*Message:* _${escapedMsg}_

*Health Score:* \`${ctx.score}/100\` \\(Threshold: ${ctx.threshold}%\\) 

*Architectural Risks Detected:*
${escapedRisks}`;

		const payload = {
			chat_id: chatId,
			parse_mode: "MarkdownV2",
			text: text,
		};
		await postRequest(telegramUrl, payload);
		return "✓ Telegram webhook alert successfully sent!";
	} catch (err) {
		return `✗ Telegram webhook failed: ${cleanErrorMessage(err)}`;
	}
}

// ─── Main entry point ────────────────────────────────────────────────

export async function sendWebhookAlerts(
	dir: string,
	result: AnalysisResult,
	score: number,
	config: ProjectConfig,
): Promise<string[]> {
	const logs: string[] = [];
	const alerts = config.alerts;

	if (!alerts) {
		logs.push("No alerts configured in .codepulse.json");
		return logs;
	}

	const hasSlack = !!alerts.slack;
	const hasDiscord = !!alerts.discord;
	const hasTelegram = !!alerts.telegram?.token && !!alerts.telegram?.chatId;

	if (!hasSlack && !hasDiscord && !hasTelegram) {
		logs.push("Alerts object exists but no Slack, Discord, or Telegram webhooks are configured");
		return logs;
	}

	const threshold = alerts.threshold !== undefined ? alerts.threshold : 80;
	if (score >= threshold) {
		logs.push(`Health Score (${score}%) is above threshold (${threshold}%). Webhooks skipped.`);
		return logs;
	}

	const gitInfo = getGitInfo(dir);
	const targetBranches = alerts.branches || ["master", "main"];

	if (gitInfo.branch !== "unknown" && !targetBranches.includes(gitInfo.branch)) {
		logs.push(`Branch '${gitInfo.branch}' is not in target branches (${targetBranches.join(", ")}). Webhooks skipped.`);
		return logs;
	}

	const ctx = buildWebhookContext(dir, result, score, threshold);

	if (hasSlack && alerts.slack) {
		logs.push(await deliverSlack(alerts.slack, ctx));
	}

	if (hasDiscord && alerts.discord) {
		logs.push(await deliverDiscord(alerts.discord, ctx));
	}

	if (hasTelegram && alerts.telegram) {
		logs.push(await deliverTelegram(alerts.telegram.token, alerts.telegram.chatId, ctx));
	}

	return logs;
}
