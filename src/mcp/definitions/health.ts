export const HEALTH_DEFINITIONS = [
	{
		name: "codepulse_identity",
		description: [
			"CRITICAL: Start here for any codebase you don't know.",
			"Provides a high-level architectural health check (0-100 score).",
			"Identifies God Files (refactor targets), Critical Nodes (high-risk areas), and Hotspots (complexity + churn).",
			"Example: Use this to assess the overall technical debt before starting a major feature.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description:
						"The directory path to analyze. Defaults to current directory.",
				},
			},
		},
	},
	{
		name: "get_project_stats",
		description: [
			"Returns quick numeric KPIs (files, lines, avg complexity, issue counts).",
			"Cheaper and faster than codepulse_identity.",
			"Example: Use this to verify if your refactoring actually reduced the average complexity of the project.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description:
						"The directory path to analyze. Defaults to current directory.",
				},
			},
		},
	},
	{
		name: "analyze_project",
		description: [
			"In-depth issue scanner with filters.",
			"Finds dead exports, complexity violations, vulnerabilities, and duplication.",
			"Example: 'analyze_project(focus=\"dead-export\")' to find unused code for pruning.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description: "The directory path to analyze.",
				},
				severity: {
					type: "string",
					enum: ["info", "warning", "error"],
					description: "Filter issues by severity.",
				},
				focus: {
					type: "string",
					enum: [
						"dead-export",
						"high-complexity",
						"god-file",
						"critical-node",
						"vulnerability",
						"duplication",
						"dependency-vulnerability",
					],
					description: "Focus on a specific type of issue.",
				},
				limit: {
					type: "number",
					description: "Limit the number of issues returned (default 15).",
				},
			},
		},
	},
	{
		name: "get_file_context",
		description: [
			"MANDATORY before editing complex files.",
			"Returns complexity, centrality (how many files depend on this), and 'Temporal Coupling' (which files usually change together with this one).",
			"Example: If a file has high centrality, you must be extremely careful with export changes.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description:
						"The relative or absolute path of the file to investigate.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file"],
		},
	},
	{
		name: "get_blast_radius",
		description: [
			"Calculates the transitive impact of a change.",
			"Finds all files that depend on this file directly OR indirectly (dependents of dependents).",
			"Example: Use this to know exactly which tests to run after changing a core utility function.",
		].join(" "),
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The relative or absolute path of the file.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file"],
		},
	},
	{
		name: "find_dead_code",
		description: "Finds unused exports (pruning target).",
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description: "The directory path to analyze.",
				},
			},
		},
	},
	{
		name: "get_hotspots",
		description: "Identifies files with high complexity + high churn.",
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description: "The directory path to analyze.",
				},
			},
		},
	},
	{
		name: "identify_orphans",
		description: "Finds files not imported by anyone.",
		inputSchema: {
			type: "object",
			properties: {
				dir: {
					type: "string",
					description: "The directory path to analyze.",
				},
			},
		},
	},
	{
		name: "get_authorship_metadata",
		description: "Identifies primary authors of a file.",
		inputSchema: {
			type: "object",
			properties: {
				file: {
					type: "string",
					description: "The relative or absolute path of the file.",
				},
				dir: {
					type: "string",
					description: "The project directory.",
				},
			},
			required: ["file"],
		},
	},
];
