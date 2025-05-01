import { createServer } from "https";
import { parse } from "url";
import next from "next";
import { readFileSync } from "fs";
import { join } from "path";

const port = parseInt(process.env.PORT || "3000", 10);
const dev = process.env.NODE_ENV !== "production";
const app = next({ dev });
const handle = app.getRequestHandler();

const options = {
	key: readFileSync(join(__dirname, "cert", "key.pem")),
	cert: readFileSync(join(__dirname, "cert", "cert.pem")),
	ca: readFileSync(join(__dirname, "cert", "csr.pem")),
};

app.prepare().then(() => {
	const server = createServer(
		{
			...options,
			rejectUnauthorized: false,
		},
		(req, res) => {
			const parsedUrl = parse(req.url!, true);
			handle(req, res, parsedUrl);
		}
	);

	server.listen(port);

	console.log(
		`> Server listening at https://localhost:${port} as ${
			dev ? "development" : process.env.NODE_ENV
		}`
	);
});
