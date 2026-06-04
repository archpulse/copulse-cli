const fs = require("node:fs");
const path = require("node:path");

function copyDir(src, dest) {
	fs.mkdirSync(dest, { recursive: true });
	const entries = fs.readdirSync(src, { withFileTypes: true });

	for (const entry of entries) {
		const srcPath = path.join(src, entry.name);
		const destPath = path.join(dest, entry.name);

		if (entry.isDirectory()) {
			copyDir(srcPath, destPath);
		} else {
			fs.copyFileSync(srcPath, destPath);
		}
	}
}

try {
	const src = path.join(__dirname, "..", "src", "locales");
	const dest = path.join(__dirname, "..", "dist", "locales");
	if (fs.existsSync(src)) {
		copyDir(src, dest);
		console.log("Locales copied successfully.");
	} else {
		console.error("Locales source directory not found:", src);
		process.exit(1);
	}
} catch (err) {
	console.error("Failed to copy locales:", err);
	process.exit(1);
}
