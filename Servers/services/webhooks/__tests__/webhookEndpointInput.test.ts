import { WEBHOOK_EVENT_TYPES } from "../webhookEvents";
import { parseCreateInput, parseUpdateInput } from "../webhookEndpointInput";

const VALID = {
  name: "Service desk",
  url: "https://a.example/hook",
  event_types: ["risk.created"],
};

/** What the refusal says to the caller, or "accepted". */
const refusal = (parse: () => unknown) => {
  try {
    parse();
  } catch (error) {
    const { code, statusCode, reason } = error as Record<string, unknown>;
    return { code, statusCode, ...(reason !== undefined && { reason }) };
  }
  return "accepted";
};
const refused = (code: string, reason?: string) => ({
  code,
  statusCode: 400,
  ...(reason && { reason }),
});

/** The same rules apply to both, so every field is tried in both. */
const bothWith = (fields: object) => [
  refusal(() => parseCreateInput({ ...VALID, ...fields })),
  refusal(() => parseUpdateInput(fields)),
];
const twice = <T>(value: T) => [value, value];

const environment = { ...process.env };
beforeEach(() => {
  delete process.env.OUTBOUND_ALLOW_LOOPBACK;
  delete process.env.OUTBOUND_BLOCK_PRIVATE_NETWORKS;
});
afterAll(() => {
  process.env = environment;
});

describe("the request as a whole", () => {
  it("returns what was sent", () => {
    expect(parseCreateInput({ ...VALID, header: { name: "X-Key", value: "abc" } })).toEqual({
      name: "Service desk",
      url: "https://a.example/hook",
      eventTypes: ["risk.created"],
      header: { name: "X-Key", value: "abc" },
    });
    expect(parseCreateInput(VALID).header).toBeNull();
    expect(parseCreateInput({ ...VALID, header: null }).header).toBeNull();
  });

  it("returns only the fields an edit names", () => {
    expect(parseUpdateInput({ name: "New" })).toEqual({ name: "New" });
    expect(parseUpdateInput({ header: null })).toEqual({ header: null });
    expect(parseUpdateInput({ header: { name: "X-Key" } })).toEqual({ header: { name: "X-Key" } });
    expect(parseUpdateInput({ status: "paused" })).toEqual({ status: "paused" });
    expect(parseUpdateInput({ status: "enabled" })).toEqual({ status: "enabled" });
  });

  it.each([undefined, null, "text", 5, [], [VALID]])("refuses %j", (body) => {
    expect(refusal(() => parseCreateInput(body))).toEqual(refused("invalid_request"));
    expect(refusal(() => parseUpdateInput(body))).toEqual(refused("invalid_request"));
  });

  it("refuses an edit that names nothing", () => {
    expect(refusal(() => parseUpdateInput({}))).toEqual(refused("invalid_request"));
  });

  it.each(["secret", "id", "organization_id", "eventTypes", "__proto__"])(
    "refuses the unknown field %s",
    (field) => {
      const body = JSON.parse(`{${JSON.stringify(field)}: 1}`);
      expect(refusal(() => parseUpdateInput(body))).toEqual(refused("invalid_request"));
      expect(
        refusal(() =>
          parseCreateInput(
            JSON.parse(`{"${field}": 1, ${JSON.stringify(VALID).slice(1)}`) as object,
          ),
        ),
      ).toEqual(refused("invalid_request"));
    },
  );

  it.each(["disabled", "Enabled", "", null, 1])("refuses the status %j", (status) => {
    expect(refusal(() => parseUpdateInput({ status }))).toEqual(refused("invalid_request"));
  });

  it("refuses a status on create", () => {
    expect(refusal(() => parseCreateInput({ ...VALID, status: "paused" }))).toEqual(
      refused("invalid_request"),
    );
  });
});

describe("name", () => {
  it("is trimmed", () => {
    expect(parseCreateInput({ ...VALID, name: "  Desk \n" }).name).toBe("Desk");
    expect(parseUpdateInput({ name: " Desk " }).name).toBe("Desk");
  });

  it("can have 255 characters, counted as the database does", () => {
    expect(bothWith({ name: "a".repeat(255) })).toEqual(twice("accepted"));
    expect(bothWith({ name: "😀".repeat(255) })).toEqual(twice("accepted"));
    expect(bothWith({ name: "😀".repeat(256) })).toEqual(twice(refused("invalid_name")));
  });

  it.each(["", "   ", "a".repeat(256), "a\0b", null, 5])("refuses %j", (name) => {
    expect(bothWith({ name })).toEqual(twice(refused("invalid_name")));
  });

  it("is needed on create", () => {
    const { name: _name, ...rest } = VALID;
    expect(refusal(() => parseCreateInput(rest))).toEqual(refused("invalid_name"));
  });
});

describe("address", () => {
  it("keeps the trailing slash, or its absence", () => {
    for (const url of ["https://a.example/x", "https://a.example/x/", "https://a.example/x?a=1/"]) {
      expect(parseCreateInput({ ...VALID, url }).url).toBe(url);
      expect(parseUpdateInput({ url }).url).toBe(url);
    }
  });

  it.each(["http://a.example/x", "ftp://a.example", "a.example/x", "", "  ", null, 5])(
    "asks for https:// when given %j",
    (url) => {
      expect(bothWith({ url })).toEqual(twice(refused("not_https")));
    },
  );

  it("is needed on create", () => {
    const { url: _url, ...rest } = VALID;
    expect(refusal(() => parseCreateInput(rest))).toEqual(refused("not_https"));
  });

  it.each([
    ["https://user:hunter2@a.example/x", "credentials"],
    ["https://169.254.169.254/", "blocked-address"],
    ["https://127.0.0.1/", "blocked-address"],
    ["https://localhost/x", "blocked-address"],
    ["https://a b.example/x", "invalid-url"],
  ])("refuses %s and says why: %s", (url, reason) => {
    expect(bothWith({ url })).toEqual(twice(refused("address_refused", reason)));
  });

  it("can have 2,048 characters, as it is stored", () => {
    const withLength = (length: number) => "https://a.example/".padEnd(length, "x");
    expect(bothWith({ url: withLength(2048) })).toEqual(twice("accepted"));
    expect(bothWith({ url: withLength(2049) })).toEqual(
      twice(refused("address_refused", "invalid-url")),
    );
    // Short as typed, but each letter is stored as six characters.
    expect(bothWith({ url: `https://a.example/${"é".repeat(400)}` })).toEqual(
      twice(refused("address_refused", "invalid-url")),
    );
  });

  it("is not quoted by the refusal", () => {
    for (const url of ["https://user:hunter2@a.example/x", "https://hunter2 .example"]) {
      try {
        parseCreateInput({ ...VALID, url });
        throw new Error("accepted");
      } catch (error) {
        expect(JSON.stringify([error, String(error)])).not.toContain("hunter2");
        expect((error as { cause?: unknown }).cause).toBeUndefined();
      }
    }
  });
});

describe("events", () => {
  it("drops repeats and keeps the order of the catalogue", () => {
    const event_types = ["task.created", "risk.created", "task.created"];
    expect(parseCreateInput({ ...VALID, event_types }).eventTypes).toEqual([
      "risk.created",
      "task.created",
    ]);
  });

  it("accepts every event of the catalogue", () => {
    expect(parseUpdateInput({ event_types: [...WEBHOOK_EVENT_TYPES] }).eventTypes).toEqual(
      WEBHOOK_EVENT_TYPES,
    );
  });

  it("asks for at least one", () => {
    expect(bothWith({ event_types: [] })).toEqual(twice(refused("no_events")));
    const { event_types: _eventTypes, ...rest } = VALID;
    expect(refusal(() => parseCreateInput(rest))).toEqual(refused("no_events"));
  });

  it.each([
    ["webhook.test"],
    ["risk.*"],
    ["risk.created", "risk.exploded"],
    [null],
    [["risk.created"]],
  ])("refuses %j", (...event_types) => {
    expect(bothWith({ event_types })).toEqual(twice(refused("invalid_request")));
  });

  it.each([null, "risk.created", { 0: "risk.created" }])(
    "refuses %j instead of a list",
    (types) => {
      expect(bothWith({ event_types: types })).toEqual(twice(refused("invalid_request")));
    },
  );
});

describe("extra header", () => {
  const withHeader = (header: unknown) => bothWith({ header });

  it.each([
    "Host",
    "hOST",
    "Content-Type",
    "CONTENT-LENGTH",
    "content-Anything",
    "Transfer-Encoding",
    "coNNection",
    "Expect",
    "Keep-Alive",
    "TE",
    "Trailer",
    "upGrade",
    "Proxy-Authorization",
    "proxy-connection",
    "Webhook-Id",
    "WEBHOOK-signature",
    "User-Agent",
  ])("refuses the name %s", (name) => {
    expect(withHeader({ name, value: "x" })).toEqual(twice(refused("header_name_refused")));
  });

  it.each(["", " X-Key", "X-Key ", "X Key", "X-Key:", "X-Kéy", "X\r\nY", "a".repeat(101), null, 5])(
    "refuses %j, which is not a field name",
    (name) => {
      expect(withHeader({ name, value: "x" })).toEqual(twice(refused("header_name_refused")));
    },
  );

  it.each(["Authorization", "X-Api-Key", "hosted", "contents", "x-webhook-id", "a".repeat(100)])(
    "accepts the name %s",
    (name) => {
      expect(withHeader({ name, value: "x" })).toEqual(twice("accepted"));
    },
  );

  it.each([
    ["a line break", "a\nb"],
    ["a carriage return", "a\rb"],
    ["a null byte", "a\0b"],
    ["another control character", "a\x01b"],
    ["a delete character", "a\x7fb"],
    ["a character outside Latin-1", "a€b"],
    ["a leading space", " a"],
    ["a trailing space", "a "],
    ["a trailing tab", "a\t"],
    ["nothing but a space", " "],
    ["nothing", ""],
    ["4,097 characters", "a".repeat(4097)],
    ["null", null],
    ["a number", 5],
  ])("refuses a value with %s", (_what, value) => {
    expect(withHeader({ name: "X-Key", value })).toEqual(twice(refused("header_value_refused")));
  });

  it.each(["Bearer a b", "a\tb", "café", "a".repeat(4096)])("accepts the value %j", (value) => {
    expect(withHeader({ name: "X-Key", value })).toEqual(twice("accepted"));
    expect(parseUpdateInput({ header: { name: "X-Key", value } }).header).toEqual({
      name: "X-Key",
      value,
    });
  });

  it("needs a value on create", () => {
    expect(refusal(() => parseCreateInput({ ...VALID, header: { name: "X-Key" } }))).toEqual(
      refused("header_value_refused"),
    );
  });

  it.each(["X-Key: a", [], 5, { name: "X-Key", value: "a", other: 1 }])("refuses %j", (header) => {
    expect(withHeader(header)).toEqual(twice(refused("invalid_request")));
  });
});
