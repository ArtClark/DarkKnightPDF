import * as esbuild from "esbuild";
// @ts-ignore - esbuild-plugin-glob ships no type declarations
import { globPlugin } from "esbuild-plugin-glob";
import fs from "node:fs/promises";
import postcss, { type Processor } from "postcss";
import cssnano from "cssnano";
import copy from "copy";
import * as sass from "sass";
import chalk from "chalk";
import figlet from "figlet";

type Css = {
	in: string;
	out: string;
};

type Assets = {
	src: string;
	dest: string;
};

const plugins: Processor[] = [];
const files: Css[] = [
	{ in: "app/css/index.sass", out: "out/css/index.css" },
	{ in: "app/css/settings.sass", out: "out/css/settings.css" },
];
const assets: Assets[] = [
	{ src: "app/assets/*", dest: "out/assets" },
	{ src: "app/*html", dest: "out" },
	{ src: "app/libs/**/**", dest: "out/libs" },
];
const ts_dirs = ["helpers", "preload", "main", "render"];
const production = process.env.NODE_ENV === "production";

console.log(chalk.blue(figlet.textSync("DarkKnightPDF")));
console.log(chalk.blue("Building...."));

await fs.mkdir("out");
await fs.mkdir("out/css");

if (production) {
	plugins.push(
		cssnano({
			preset: [
				"advanced",
				{
					discardComments: {
						removeAll: true,
					},
					discardEmpty: true,
					normalizeUrl: true,
					autoprefixer: true,
				},
			],
		}),
	);
}

async function assemble(fn: Css): Promise<void> {
	const css = await sass.compileAsync(fn.in, {
		loadPaths: ["node_modules"],
	});
	const postcss_out = await postcss(plugins).process(css.css, {
		from: fn.in,
		to: fn.out,
	});
	fs.writeFile(fn.out, postcss_out.css);
	if (postcss_out.map) {
		fs.writeFile(`${fn.out}.map`, postcss_out.map.toString());
	}
}

async function copy_asset(fn: Assets): Promise<void> {
	copy(fn.src, fn.dest, (err, _) => {
		if (err) throw err;
	});
}

for (const dir of ts_dirs) {
	if (dir === "render") {
		esbuild.build({
			entryPoints: ["app/render/*.ts"],
			outdir: "out/render",
			bundle: true,
			format: "esm",
			minify: production,
			plugins: [globPlugin()],
		});
	} else {
		const isPreload = dir === "preload";
		esbuild.build({
			entryPoints: [`app/${dir}/*.ts`],
			outdir: `out/${dir}`,
			bundle: true,
			treeShaking: true,
			minify: production,
			format: "cjs",
			platform: "node",
			// Preload must be self-contained for the sandbox; main/helpers can use node_modules.
			packages: isPreload ? "bundle" : "external",
			external: isPreload ? ["electron"] : undefined,
			// CJS output must use .cjs while package.json is "type": "module".
			outExtension: { ".js": ".cjs" },
			plugins: [globPlugin()],
		});
	}
}

for (const pair of files) {
	assemble(pair).catch((e) => {
		console.error(e);
	});
}

for (const asset of assets) {
	copy_asset(asset).catch((e) => {
		console.error(e);
	});
}

console.log(chalk.blue("Done...."));
