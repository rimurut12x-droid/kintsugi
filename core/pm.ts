export type PM = "npm" | "pnpm" | "yarn";

export function detectPM(files: string[]): PM {
  if (files.includes("pnpm-lock.yaml")) return "pnpm";
  if (files.includes("yarn.lock")) return "yarn";
  return "npm";
}

export function pmCommands(pm: PM) {
  switch (pm) {
    case "pnpm":
      return {
        install: "corepack enable && pnpm install --frozen-lockfile=false",
        bump: (pkg: string) => `pnpm add ${pkg}@latest`,
        outdated: "pnpm outdated --format json",
        run: (script: string) => `pnpm run ${script}`,
      };
    case "yarn":
      return {
        install: "corepack enable && yarn install",
        bump: (pkg: string) => `yarn add ${pkg}@latest`,
        outdated: "yarn outdated --json",
        run: (script: string) => `yarn run ${script}`,
      };
    default:
      return {
        install: "npm ci || npm install",
        bump: (pkg: string) => `npm install ${pkg}@latest`,
        outdated: "npm outdated --json",
        run: (script: string) => `npm run ${script}`,
      };
  }
}
