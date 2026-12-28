import { runConnectorContract } from "../src/testkit.js";
import { DemoConnector } from "../src/demo.js";

runConnectorContract(
  "demo",
  async () => new DemoConnector("demo", async (file) => new Blob([`fake ${file}`])),
  { expectDocuments: 7 },
);
