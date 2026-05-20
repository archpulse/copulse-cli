export interface ArchitectureLayer {
	name: string;
	pattern: string; // Regex or Glob pattern
	allowDependenciesFrom?: string[]; // List of layer names
}

export interface WebhookAlertsConfig {
	slack?: string;
	discord?: string;
	telegram?: {
		token: string;
		chatId: string;
	};
	threshold?: number;
	branches?: string[];
}

export interface ProjectConfig {
	maxComplexity?: number;
	godFileLines?: number;
	godFileImports?: number;
	criticalNodeThreshold?: number;
	duplicationThreshold?: number;
	exclude?: string[];
	rootDir?: string;
	precision?: boolean | "auto";
	architecture?: {
		layers: ArchitectureLayer[];
		strict?: boolean;
	};
	alerts?: WebhookAlertsConfig;
}

export interface ScanOptions {
	dir: string;
	exclude: string[];
	extensions: string[];
	maxFiles?: number;
}

