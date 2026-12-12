import { adapterOas } from "@kubb/adapter-oas";
import { pluginFetch } from "@kubb/plugin-fetch";
import { pluginReactQuery } from "@kubb/plugin-react-query";
import { pluginTs } from "@kubb/plugin-ts";
import { defineConfig } from "kubb/config";

export default defineConfig({
    input: "./openapi.json",
    output: { path: "./src/gen", clean: true, barrel: { type: "named" } },
    adapter: adapterOas({ integerType: "number" }),
    plugins: [
        pluginTs(),
        pluginFetch({ returnType: "data" }),
        pluginReactQuery({ hooks: true }),
    ],
});
