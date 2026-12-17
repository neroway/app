import cwv from "eslint-config-next/core-web-vitals";
import ts from "eslint-config-next/typescript";

const config = [
  { ignores: [".next/**", "out/**", "node_modules/**", "next-env.d.ts", "scripts/**", "deploy/**", "public/engine/**"] },
  ...cwv,
  ...ts,
];

export default config;
