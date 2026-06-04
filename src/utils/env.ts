import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import { execSync } from "node:child_process";

let pathCache: Set<string> | null = null;
const commandCache = new Map<string, boolean>();

function getPathCache(): Set<string> {
	if (pathCache) return pathCache;
	const set = new Set<string>();
	const pathEnv = process.env.PATH || "";
	const delimiter = process.platform === "win32" ? ";" : ":";
	const dirs = pathEnv.split(delimiter);

	for (const dir of dirs) {
		if (!dir) continue;
		try {
			const files = fs.readdirSync(dir);
			for (const file of files) {
				set.add(file.toLowerCase());
			}
		} catch {
			// Ignore inaccessible directories in PATH
		}
	}
	pathCache = set;
	return pathCache;
}

export function resolveLocalPath(cmd: string, startDir: string): string | null {
	let current = startDir;
	while (current !== path.dirname(current)) {
		const localPath = path.join(current, "node_modules", ".bin", cmd);
		if (fs.existsSync(localPath)) {
			return localPath;
		}
		if (process.platform === "win32") {
			for (const ext of [".cmd", ".bat", ".exe", ".ps1"]) {
				if (fs.existsSync(localPath + ext)) {
					return localPath + ext;
				}
			}
		}
		current = path.dirname(current);
	}
	return null;
}

function hasGlobalCommand(cmd: string): boolean {
	if (path.isAbsolute(cmd) || cmd.includes(path.sep)) {
		try {
			return fs.existsSync(cmd) && fs.statSync(cmd).isFile();
		} catch {
			return false;
		}
	}

	const cache = getPathCache();
	const platform = os.platform();
	const cleanCmd = cmd.toLowerCase();

	if (platform === "win32") {
		const ext = path.extname(cleanCmd);
		if (ext) {
			return cache.has(cleanCmd);
		}
		const winExts = [".exe", ".cmd", ".bat", ".ps1"];
		return winExts.some((e) => cache.has(cleanCmd + e));
	} else {
		return cache.has(cleanCmd);
	}
}

export function isCommandAvailable(cmd: string, rootDir?: string): boolean {
	const cacheKey = `${cmd}:${rootDir || ""}`;
	if (commandCache.has(cacheKey)) {
		return commandCache.get(cacheKey)!;
	}

	let available = false;
	try {
		if (cmd === "cargo-clippy") {
			// Check if cargo is available in PATH first to avoid slow subprocess spawn
			if (!isCommandAvailable("cargo", rootDir)) {
				available = false;
			} else {
				execSync("cargo clippy --version", { stdio: "ignore" });
				available = true;
			}
		} else {
			available = hasGlobalCommand(cmd);
			if (!available && rootDir) {
				const resolved = resolveLocalPath(cmd, rootDir);
				if (resolved) {
					available = true;
				}
			}
		}
	} catch {
		available = false;
	}

	commandCache.set(cacheKey, available);
	return available;
}
