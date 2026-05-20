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

	// If we are not on the target branch, skip
	if (gitInfo.branch !== "unknown" && !targetBranches.includes(gitInfo.branch)) {
		logs.push(`Branch '${gitInfo.branch}' is not in target branches (${targetBranches.join(", ")}). Webhooks skipped.`);
		return logs;
	}

	const projectName = path.basename(dir);
	const godFilesCount = result.godFiles.length;
	const circularCount = result.circularDependencies.length;
	const deadCount = result.deadExports.length;
	const criticalCount = result.criticalFiles.length;

	const risksText = `• 🏗️ God Files: ${godFilesCount}
• 🔗 Circular Dependencies: ${circularCount}
• 👻 Critical Central Nodes: ${criticalCount}
• 💀 Dead Exports: ${deadCount}
• 🔥 Complexity Hotspots: ${result.hotspots.length}`;

	// 1. Deliver Slack
	if (hasSlack && alerts.slack) {
		if (isPlaceholder(alerts.slack)) {
			logs.push("⚠ Slack webhook skipped: Placeholder URL detected");
		} else {
			try {
				const slackPayload = {
					blocks: [
						{
							type: "header",
							text: {
								type: "plain_text",
								text: "🚨 CodePulse: Architectural Drift Detected!",
								emoji: true,
							},
						},
						{
							type: "section",
							text: {
								type: "mrkdwn",
								text: `*Project:* \`${projectName}\`\n*Branch:* \`${gitInfo.branch}\` | *Commit:* \`${gitInfo.commitHash}\` by *${gitInfo.author}*\n*Message:* _${gitInfo.message}_`,
							},
						},
						{
							type: "section",
							text: {
								type: "mrkdwn",
								text: `*Health Score:* \`${score}/100\` (Threshold: \`${threshold}%\`) 🔴`,
							},
						},
						{
							type: "divider",
						},
						{
							type: "section",
							text: {
								type: "mrkdwn",
								text: `*Architectural Risks Detected:*\n${risksText}`,
							},
						},
					],
				};
				await postRequest(alerts.slack, slackPayload);
				logs.push("✓ Slack webhook alert successfully sent!");
			} catch (err) {
				logs.push(`✗ Slack webhook failed: ${cleanErrorMessage(err)}`);
			}
		}
	}

	// 2. Deliver Discord
	if (hasDiscord && alerts.discord) {
		if (isPlaceholder(alerts.discord)) {
			logs.push("⚠ Discord webhook skipped: Placeholder URL detected");
		} else {
			try {
				const discordPayload = {
					embeds: [
						{
							title: "🚨 Architectural Drift Alert — Health Score Low",
							description: `**Commit:** \`${gitInfo.commitHash}\` by **${gitInfo.author}**\n**Message:** "${gitInfo.message}"`,
							color: 15158332, // Red: #e74c3c
							fields: [
								{ name: "Project", value: projectName, inline: true },
								{ name: "Branch", value: gitInfo.branch, inline: true },
								{ name: "Health Score", value: `**${score}/100** (Threshold: ${threshold}%)`, inline: false },
								{ name: "Architectural Risks", value: risksText, inline: false },
							],
							timestamp: new Date().toISOString(),
							footer: {
								text: "CodePulse Continuous Architectural Intelligence",
							},
						},
					],
				};
				await postRequest(alerts.discord, discordPayload);
				logs.push("✓ Discord webhook alert successfully sent!");
			} catch (err) {
				logs.push(`✗ Discord webhook failed: ${cleanErrorMessage(err)}`);
			}
		}
	}

	// 3. Deliver Telegram
	if (hasTelegram && alerts.telegram) {
		const { token, chatId } = alerts.telegram;
		if (isPlaceholder(token) || isPlaceholder(chatId)) {
			logs.push("⚠ Telegram webhook skipped: Placeholder credentials detected");
		} else {
			try {
				const telegramUrl = `https://api.telegram.org/bot${token}/sendMessage`;
				const escapedProject = projectName.replace(/[_*[\]()~`>#+-=|{}.!]/g, "\\$&");
				const escapedAuthor = gitInfo.author.replace(/[_*[\]()~`>#+-=|{}.!]/g, "\\$&");
				const escapedMsg = gitInfo.message.replace(/[_*[\]()~`>#+-=|{}.!]/g, "\\$&");
				const escapedRisks = risksText.replace(/[_*[\]()~`>#+-=|{}.!]/g, "\\$&");

				const text = `*🚨 CodePulse: Architectural Drift Detected\\!*

*Project:* \`${escapedProject}\`
*Branch:* \`${gitInfo.branch}\`
*Commit:* \`${gitInfo.commitHash}\` by *${escapedAuthor}*
*Message:* _${escapedMsg}_

*Health Score:* \`${score}/100\` \\(Threshold: ${threshold}%\\) 🔴

*Architectural Risks Detected:*
${escapedRisks}`;

				const telegramPayload = {
					chat_id: chatId,
					parse_mode: "MarkdownV2",
					text: text,
				};
				await postRequest(telegramUrl, telegramPayload);
				logs.push("✓ Telegram webhook alert successfully sent!");
			} catch (err) {
				logs.push(`✗ Telegram webhook failed: ${cleanErrorMessage(err)}`);
			}
		}
	}

	return logs;
}
