import * as path from "node:path";
import { analyze } from "../analyzer";
import type { AnalysisResult } from "../types/analysis";

/**
 * Run analysis on a directory and pass the result to a callback.
 * This consolidates the `analyze` import to reduce the import pressure
 * on `src/analyzer/index.ts` (critical node mitigation).
 */
export async function runWithAnalysis(
	dir: string,
	opts: {
		strict?: boolean;
		precision?: boolean | "auto";
		silent?: boolean;
		pro?: boolean;
		cache?: any;
	} = {},
): Promise<AnalysisResult> {
	const absDir = path.resolve(dir);
	return analyze(absDir, opts);
}
