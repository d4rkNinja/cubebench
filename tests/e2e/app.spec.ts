import { expect, test, type Page } from "@playwright/test";

const SETTINGS_KEY = "cubebench-settings";

interface CdpNode {
  nodeName: string;
  attributes?: string[];
  children?: CdpNode[];
  shadowRoots?: CdpNode[];
}

function findCanvas(node: CdpNode): CdpNode | null {
  if (node.nodeName === "CANVAS") return node;
  for (const child of node.children ?? []) {
    const found = findCanvas(child);
    if (found) return found;
  }
  for (const shadow of node.shadowRoots ?? []) {
    const found = findCanvas(shadow);
    if (found) return found;
  }
  return null;
}

async function seedSettings(
  page: Page,
  state: Record<string, unknown>,
): Promise<void> {
  await page.addInitScript(
    ({ key, value }) => {
      window.localStorage.setItem(key, value);
    },
    {
      key: SETTINGS_KEY,
      value: JSON.stringify({ state, version: 1 }),
    },
  );
}

async function openPlayground(page: Page): Promise<void> {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "PLAYGROUND" }),
  ).toBeVisible();
  await expect(page.getByText("Preparing benchmark…")).toBeHidden();
}

test("playground renders the 2D net and controls without console errors", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await seedSettings(page, { viewerMode: "2d" });
  await openPlayground(page);

  await expect(page.getByTestId("cube-net")).toBeVisible();
  await expect(page.getByTestId("sticker")).toHaveCount(54);
  await expect(
    page.getByRole("button", { name: "Start AI Solver" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Run metrics" })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Decision inspector" }),
  ).toBeVisible();
  await expect(
    page.getByText("No moves yet. Start the solver or run a single decision step."),
  ).toBeVisible();

  await expect(page.getByText("made by d4rkninja")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "@th3d4rkninja" }),
  ).toHaveAttribute("href", "https://x.com/th3d4rkninja");
  await expect(
    page.getByRole("link", { name: "d4rkninja.devprofile.info" }),
  ).toHaveAttribute("href", "https://d4rkninja.devprofile.info");

  expect(errors).toEqual([]);
});

test("the 3D viewer lazy-loads and toggles to the 2D net", async ({ page }) => {
  await openPlayground(page);

  await expect(page.locator("twisty-player")).toBeVisible({
    timeout: 15_000,
  });

  const client = await page.context().newCDPSession(page);
  await expect
    .poll(
      async () => {
        const tree = await client.send("DOM.getDocument", {
          depth: -1,
          pierce: true,
        });
        const canvas = findCanvas(tree.root as unknown as CdpNode);
        const attributes = canvas?.attributes ?? [];
        const index = attributes.indexOf("height");
        return index === -1 ? 0 : Number(attributes[index + 1]);
      },
      { timeout: 15_000 },
    )
    .toBeGreaterThan(0);

  await page
    .getByRole("button", { name: "Toggle 3D or 2D viewer" })
    .click();
  await expect(page.getByTestId("cube-net")).toBeVisible();
  await expect(page.getByTestId("sticker")).toHaveCount(54);
});

test("starting without an API key opens the key dialog", async ({ page }) => {
  await seedSettings(page, { viewerMode: "2d" });
  await openPlayground(page);

  await page.getByRole("button", { name: "Start AI Solver" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "SubQ API key" }),
  ).toBeVisible();
});

test("the API key stays in memory and never reaches web storage", async ({
  page,
}) => {
  await seedSettings(page, { viewerMode: "2d" });
  await openPlayground(page);

  const secret = "sk-test-memory-only-123";
  await page.getByRole("button", { name: "Connect API" }).click();
  await page.locator("#subq-api-key").fill(secret);
  await page.getByRole("button", { name: "Save in memory" }).click();
  await page.keyboard.press("Escape");

  await expect(page.getByRole("button", { name: "API key set" })).toBeVisible();

  const storage = await page.evaluate(() => ({
    local: Object.entries(window.localStorage),
    session: Object.entries(window.sessionStorage),
  }));
  expect(JSON.stringify(storage)).not.toContain(secret);
  expect(JSON.stringify(storage)).not.toContain("sk-test");

  await page.reload();
  await expect(page.getByRole("button", { name: "Connect API" })).toBeVisible();
});

test("settings apply and persist theme without a server", async ({ page }) => {
  await seedSettings(page, { viewerMode: "2d" });
  await openPlayground(page);

  await page.getByRole("button", { name: "Open settings" }).click();
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByText(/Pricing snapshot/)).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();

  await page.getByRole("button", { name: "Toggle theme" }).click();
  await expect(page.locator("html")).toHaveClass(/light/);

  const stored = await page.evaluate(
    (key) => window.localStorage.getItem(key),
    SETTINGS_KEY,
  );
  expect(stored).toContain('"theme":"light"');
});

test("results and methodology routes render", async ({ page }) => {
  await seedSettings(page, { viewerMode: "2d" });
  await openPlayground(page);

  await page.getByRole("button", { name: "Results" }).click();
  await expect(page.getByRole("heading", { name: "RESULTS" })).toBeVisible();
  await expect(page.getByText("Run history")).toBeVisible();
  await expect(page.getByText("Comparison by scramble length")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "JSON", exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Methodology" }).click();
  await expect(
    page.getByRole("heading", { name: "METHODOLOGY" }),
  ).toBeVisible();
  await expect(
    page.getByText("Memory-Aware AI Successor Decision"),
  ).toBeVisible();
});

for (const width of [320, 375, 430, 768, 1024, 1440]) {
  test(`no horizontal overflow at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await seedSettings(page, { viewerMode: "2d" });
    await openPlayground(page);
    await expect(page.getByTestId("cube-net")).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(1);
  });
}

test("secondary routes fit a 320px viewport", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await seedSettings(page, { viewerMode: "2d" });
  await openPlayground(page);

  await page.getByRole("button", { name: "Results" }).click();
  await expect(page.getByRole("heading", { name: "RESULTS" })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);

  await page.getByRole("button", { name: "Methodology" }).click();
  await expect(
    page.getByRole("heading", { name: "METHODOLOGY" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    ),
  ).toBeLessThanOrEqual(1);
});

test("a long run never scrolls the page sideways", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await seedSettings(page, { viewerMode: "2d", animationSpeed: 4 });

  const actionIds = [
    "UP_CW", "UP_CCW", "UP_180", "RIGHT_CW", "RIGHT_CCW", "RIGHT_180",
    "FRONT_CW", "FRONT_CCW", "FRONT_180", "DOWN_CW", "DOWN_CCW", "DOWN_180",
    "LEFT_CW", "LEFT_CCW", "LEFT_180", "BACK_CW", "BACK_CCW", "BACK_180",
  ];
  const choices = ["UP_CW", "RIGHT_CW", "UP_CCW", "RIGHT_CCW"];
  let turn = 0;

  await page.route("https://api.subq.ai/v1/systemone", async (route) => {
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,HEAD,POST,OPTIONS",
      "access-control-allow-headers": "authorization,content-type",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    const choice = choices[turn++ % choices.length] ?? "UP_CW";
    const probabilities = Object.fromEntries(
      actionIds.map((id) => [id, id === choice ? 0.4 : 0.6 / 17]),
    );
    await route.fulfill({
      status: 200,
      headers: { ...cors, "content-type": "application/json" },
      body: JSON.stringify({
        model: "subq-snap-1.3",
        answers: {
          next_move: {
            type: "choice",
            choice,
            probabilities,
            confidence: 0.8,
          },
        },
        usage: { input_tokens: 320, output_tokens: 24 },
      }),
    });
  });

  await openPlayground(page);
  await page.getByRole("button", { name: "Connect API" }).click();
  await page.locator("#subq-api-key").fill("sk-test-layout-key");
  await page.getByRole("button", { name: "Save in memory" }).click();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Start AI Solver" }).click();

  await expect
    .poll(
      () =>
        page
          .locator('section[aria-label="Move timeline"] button[title^="Step "]')
          .count(),
      { timeout: 30_000 },
    )
    .toBeGreaterThanOrEqual(20);

  const layout = await page.evaluate(() => {
    const strip = document.querySelector(
      'section[aria-label="Move timeline"] div.overflow-x-auto',
    );
    return {
      scrollX: window.scrollX,
      overflow: document.documentElement.scrollWidth - window.innerWidth,
      stageWidth:
        document
          .querySelector('section[aria-label="Cube stage"]')
          ?.getBoundingClientRect().width ?? 0,
      stripClient: strip?.clientWidth ?? 0,
      stripScroll: strip?.scrollWidth ?? 0,
    };
  });

  expect(layout.scrollX).toBe(0);
  expect(layout.overflow).toBeLessThanOrEqual(1);
  expect(layout.stageWidth).toBeLessThan(700);
  expect(layout.stripScroll).toBeGreaterThan(layout.stripClient);
});

test("move check reports the result and a SubQ score without changing the run", async ({
  page,
}) => {
  await page.route("https://api.subq.ai/v1/systemone", async (route) => {
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,HEAD,POST,OPTIONS",
      "access-control-allow-headers": "authorization,content-type",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({
      status: 200,
      headers: { ...cors, "content-type": "application/json" },
      body: JSON.stringify({
        model: "subq-snap-1.3",
        answers: {
          move_score: {
            type: "score",
            score: 3.4,
            legend: {
              "0": "Worse",
              "1": "Slight loss",
              "2": "Neutral",
              "3": "Progress",
              "4": "Completes",
            },
            probabilities: {
              "0": 0.02,
              "1": 0.05,
              "2": 0.08,
              "3": 0.5,
              "4": 0.35,
            },
            confidence: 0.72,
          },
        },
        usage: { input_tokens: 900, output_tokens: 0 },
      }),
    });
  });

  await seedSettings(page, { viewerMode: "2d" });
  await openPlayground(page);
  await page.getByRole("button", { name: "Connect API" }).click();
  await page.locator("#subq-api-key").fill("sk-test-move-check");
  await page.getByRole("button", { name: "Save in memory" }).click();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Check a move" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText("Pick one of the 18 legal moves to check it."),
  ).toBeVisible();

  await dialog.getByRole("button", { name: "U", exact: true }).click();
  await expect(dialog.getByText("Result", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/^match \d+%$/)).toBeVisible();

  await dialog.getByRole("button", { name: "Score with SubQ" }).click();
  await expect(dialog.getByText("3.40")).toBeVisible();
  await expect(dialog.getByText("/ 4 · Progress")).toBeVisible();
  await expect(dialog.getByText(/confidence 72%/)).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(
    page.locator('section[aria-label="Move timeline"]'),
  ).toContainText("No moves yet");
});

test("the LLM switch runs the solver through SubQ Savant", async ({
  page,
}) => {
  await seedSettings(page, {
    defaultDifficulty: 5,
    viewerMode: "2d",
    animationSpeed: 4,
  });

  const choices = [["U"], ["R"], ["U'"], ["R'"]];
  let turn = 0;
  // The solver now uses the direct streaming Responses API (SSE), so mock
  // POST /v1/responses with a response.completed event carrying a
  // function_call output item.
  await page.route("https://api.subq.ai/v1/responses", async (route) => {
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,HEAD,POST,OPTIONS",
      "access-control-allow-headers": "authorization,content-type",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    turn += 1;
    const choice = choices[(turn - 1) % choices.length] ?? ["U"];
    const response = {
      id: `resp_${turn}`,
      object: "response",
      status: "completed",
      model: "subq-savant-1.4",
      output: [
        { type: "reasoning", status: "completed" },
        {
          type: "function_call",
          status: "completed",
          call_id: `call_${turn}`,
          name: "move_cube",
          arguments: JSON.stringify({ moves: choice }),
        },
      ],
      usage: {
        input_tokens: 500,
        input_tokens_details: { cached_tokens: 0 },
        output_tokens: 20,
        output_tokens_details: { reasoning_tokens: 15 },
        total_tokens: 520,
      },
    };
    const sse = [
      `event: response.created\ndata: ${JSON.stringify({ type: "response.created", response: { id: response.id, status: "in_progress" } })}\n`,
      `event: response.output_item.added\ndata: ${JSON.stringify({ type: "response.output_item.added", item: { type: "reasoning", status: "in_progress" } })}\n`,
      `event: response.output_item.done\ndata: ${JSON.stringify({ type: "response.output_item.done", item: { type: "reasoning", status: "completed" } })}\n`,
      `event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response })}\n`,
    ].join("\n");
    await route.fulfill({
      status: 200,
      headers: { ...cors, "content-type": "text/event-stream" },
      body: sse,
    });
  });

  await openPlayground(page);
  await page.getByRole("button", { name: "Connect API" }).click();
  await page.locator("#subq-api-key").fill("sk-test-llm-switch");
  await page.getByRole("button", { name: "Save in memory" }).click();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "LLM", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "LLM", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  // The header names the selected model before the first request commits.
  await expect(page.getByText("subq-savant-1.4").first()).toBeVisible();

  await page.getByRole("button", { name: "Start AI Solver" }).click();

  await expect
    .poll(
      () =>
        page
          .locator('section[aria-label="Move timeline"] button[title^="Step "]')
          .count(),
      { timeout: 30_000 },
    )
    .toBeGreaterThanOrEqual(2);

  await expect(page.getByText("subq-savant-1.4").first()).toBeVisible();
});

test("shows the in-flight request while SubQ answers", async ({ page }) => {
  await seedSettings(page, { viewerMode: "2d" });
  const actionIds = [
    "UP_CW", "UP_CCW", "UP_180", "RIGHT_CW", "RIGHT_CCW", "RIGHT_180",
    "FRONT_CW", "FRONT_CCW", "FRONT_180", "DOWN_CW", "DOWN_CCW", "DOWN_180",
    "LEFT_CW", "LEFT_CCW", "LEFT_180", "BACK_CW", "BACK_CCW", "BACK_180",
  ];
  await page.route("https://api.subq.ai/v1/systemone", async (route) => {
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "GET,HEAD,POST,OPTIONS",
      "access-control-allow-headers": "authorization,content-type",
    };
    if (route.request().method() === "OPTIONS") {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const probabilities = Object.fromEntries(
      actionIds.map((id) => [id, id === "UP_CW" ? 0.9 : 0.1 / 17]),
    );
    await route.fulfill({
      status: 200,
      headers: { ...cors, "content-type": "application/json" },
      body: JSON.stringify({
        model: "subq-snap-1.3",
        answers: {
          next_move: {
            type: "choice",
            choice: "UP_CW",
            probabilities,
            confidence: 0.8,
          },
        },
        usage: { input_tokens: 320, output_tokens: 0 },
      }),
    });
  });

  await openPlayground(page);
  await page.getByRole("button", { name: "Connect API" }).click();
  await page.locator("#subq-api-key").fill("sk-test-pending");
  await page.getByRole("button", { name: "Save in memory" }).click();
  await page.keyboard.press("Escape");

  await page.getByRole("button", { name: "Run a single decision" }).click();
  await expect(page.getByText(/Model request in flight/)).toBeVisible();
  await expect(page.getByText(/Model request in flight/)).toBeHidden({
    timeout: 15_000,
  });
  await expect(
    page.locator('section[aria-label="Move timeline"] button[title^="Step "]'),
  ).toHaveCount(1);
});
