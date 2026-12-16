import { describe, expect, it } from "vitest";
import { getArticle } from "@user-guide-content/userGuideConfig";
import { NAV_GROUPS } from "../navConfig";
import { NAV_CARDS } from "../navCards";
import * as common from "../../../../i18n/modules/common";
import * as changeNotice from "../../../../i18n/modules/changeNotice";

const topLevelIds = NAV_GROUPS.flatMap((group) => group.items.map((item) => item.id));

/** Strings the card itself shows, besides each card's description and examples. */
const CARD_UI_STRINGS = ["For example", "On the website", "On the website, opens in a new tab"];

describe("NAV_CARDS", () => {
  it("has a card for every top-level sidebar item", () => {
    const missing = topLevelIds.filter((id) => !NAV_CARDS[id]);
    expect(missing).toEqual([]);
  });

  it("has no card for an id that is not a top-level item", () => {
    const stray = Object.keys(NAV_CARDS).filter((id) => !topLevelIds.includes(id));
    expect(stray).toEqual([]);
  });

  const guidePaths = Object.entries(NAV_CARDS).flatMap(([id, { guidePath }]) =>
    guidePath ? [[id, guidePath]] : [],
  );
  it("only leaves out the guide of an area that has none", () => {
    const without = Object.keys(NAV_CARDS).filter((id) => !NAV_CARDS[id].guidePath);
    expect(without).toEqual(["user-controls"]);
  });

  it.each(guidePaths)("%s links to a guide article that exists", (_id, guidePath) => {
    const [collectionId, articleId] = guidePath.split("/");
    expect(articleId).toBeTruthy();
    expect(getArticle(collectionId, articleId)).toBeDefined();
  });

  // The sidebar is on every route, so its strings must be in `common`, the
  // module that always loads. "Read the guide" comes from changeNotice, which
  // also always loads.
  const strings = [
    ...CARD_UI_STRINGS,
    ...Object.values(NAV_CARDS).flatMap((card) => [card.description, ...card.examples]),
  ];
  it.each(["de", "fr", "es"] as const)(
    "every card string has a %s translation in common",
    (lang) => {
      const dictionary = common[lang];
      const untranslated = strings.filter((key) => !dictionary[key]?.trim());
      expect(untranslated).toEqual([]);
      expect(changeNotice[lang]["Read the guide"]).toBeTruthy();
    },
  );
});
