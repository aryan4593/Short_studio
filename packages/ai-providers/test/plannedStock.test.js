import test from "node:test";
import assert from "node:assert/strict";
import { OpenverseMediaProvider } from "../src/openverseMediaProvider.js";
import { PexelsMediaProvider } from "../src/pexelsMediaProvider.js";
import { PixabayMediaProvider } from "../src/pixabayMediaProvider.js";
import { rerankStockThumbnails } from "../src/stockClipRanker.js";

const request = {
  description: "Smooth track alongside a cherry blossom canal",
  shotQuery: "Philosopher's Path cherry blossoms",
  requiredTerms: ["Philosopher's Path"],
};

const jpeg = () => new Response(new Uint8Array(256), { headers: { "content-type": "image/jpeg" } });
const mp4 = () => new Response(new Uint8Array(256), { headers: { "content-type": "video/mp4" } });

test("planned Commons search keeps the landmark and ranks relevant licensed images", async () => {
  const calls = [];
  const provider = new OpenverseMediaProvider({
    fetchFn: async (url) => {
      calls.push(url);
      const address = new URL(url);
      if (address.hostname === "api.openverse.org") {
        return Response.json({
          results: [{ id: "1", title: "Philosopher’s Path cherry blossom", license: "by-nc" }],
        });
      }
      if (address.hostname !== "commons.wikimedia.org") return jpeg();
      function page(pageid, title, width, height, license = "CC BY 4.0", categories = "") {
        return {
          pageid,
          title,
          imageinfo: [
            {
              mime: "image/jpeg",
              width,
              height,
              url: `https://upload.wikimedia.org/${pageid}.jpg`,
              extmetadata: {
                LicenseShortName: { value: license },
                Categories: { value: categories },
                Artist: { value: '<a href="https://example.test">Photographer</a>' },
              },
            },
          ],
        };
      }
      return Response.json({
        query: {
          pages: [
            page(1, "Old Mangotsfield Station train window", 1080, 1920),
            page(2, "Philosopher’s Path cherry blossom", 1080, 1920, "CC BY-ND 4.0"),
            page(3, "Philosopher’s Path cherry blossom", 1600, 900),
            page(4, "Philosopher’s Path cherry blossom", 1080, 1920),
            page(6, "Philosopher’s Path cherry blossom illustration", 1080, 1920),
            page(
              5,
              "Philosopher’s Path cherry blossom",
              1080,
              1920,
              "CC BY 4.0",
              "Taken with Sony",
            ),
          ],
        },
      });
    },
  });
  const asset = await provider.resolveImage({ ...request, excludeIds: ["4"] });
  assert.equal(asset.providerAssetId, "5");
  assert.equal(asset.attribution, "Photographer · Wikimedia Commons");
  assert.deepEqual(calls.map((url) => new URL(url).searchParams.get("gsrsearch")).filter(Boolean), [
    `${request.shotQuery} filetype:bitmap`,
  ]);
  assert.deepEqual(
    calls.filter((value) => value.startsWith("https://upload.wikimedia.org/")),
    ["https://upload.wikimedia.org/5.jpg"],
  );
});

test("planned Pexels search stops when available stock belongs to another location", async () => {
  const searches = [];
  const provider = new PexelsMediaProvider({
    apiKey: "test-key",
    fetchFn: async (url) => {
      const requestUrl = new URL(url);
      assert.equal(requestUrl.hostname, "api.pexels.com", "mismatches must never download");
      searches.push(requestUrl.searchParams.get("query"));
      return Response.json({
        photos: [
          {
            id: 3,
            alt: "Finnish lake at sunset",
            width: 1080,
            height: 1920,
            src: { original: "https://images.pexels.com/3.jpg" },
          },
        ],
      });
    },
  });
  await assert.rejects(
    provider.resolveImage({
      description: "Wide lake at sunset",
      fallbackQuery: "cinematic lake",
      shotQuery: "Mount Fuji lake",
      requiredTerms: ["Mount Fuji"],
    }),
    { code: "MEDIA_NOT_FOUND" },
  );
  assert.deepEqual(searches, ["Mount Fuji lake", "Mount Fuji"]);
});

test("an exact Commons file request skips stock search and verifies its license", async () => {
  const title = "File:Cherry blossoms in Kyoto.jpg";
  let license = "CC BY 4.0";
  const provider = new OpenverseMediaProvider({
    fetchFn: async (url) => {
      const address = new URL(url);
      if (address.hostname === "upload.wikimedia.org") return jpeg();
      assert.equal(address.hostname, "commons.wikimedia.org");
      assert.equal(address.searchParams.get("titles"), title);
      assert.equal(address.searchParams.get("generator"), null);
      return Response.json({
        query: {
          pages: [
            {
              pageid: 70,
              title,
              imageinfo: [
                {
                  mime: "image/jpeg",
                  url: "https://upload.wikimedia.org/70.jpg",
                  extmetadata: { LicenseShortName: { value: license } },
                },
              ],
            },
          ],
        },
      });
    },
  });
  const lookup = { description: title, shotQuery: title };
  assert.equal((await provider.resolveImage(lookup)).providerAssetId, "70");
  license = "CC BY-ND 4.0";
  await assert.rejects(provider.resolveImage(lookup), { code: "MEDIA_NOT_FOUND" });
});

test("planned Pixabay video search checks relevance, avoids duplicates and caches search results", async () => {
  let searchCount = 0;
  const fetchFn = async (url) => {
    if (new URL(url).hostname !== "pixabay.com") return mp4();
    searchCount++;
    function hit(id, tags, duration, width, height) {
      return {
        id,
        tags,
        duration,
        videos: { large: { url: `https://cdn.pixabay.com/${id}.mp4`, width, height } },
      };
    }
    return Response.json({
      hits: [
        hit(1, "finland, lake, sunset", 10, 1080, 1920),
        hit(2, "mount fuji, lake, sunset", 10, 1080, 1920),
        hit(3, "mt fuji, lake, sunset", 2, 1080, 1920),
        hit(4, "mt fuji, lake, sunset", 10, 1920, 1080),
        hit(5, "mt fuji, lake, sunset", 10, 1080, 1920),
      ],
    });
  };
  const options = {
    description: "Sunset wide shot",
    shotQuery: "Mount Fuji lake",
    requiredTerms: ["Mount Fuji"],
    excludeIds: ["video:2"],
  };
  const firstProvider = new PixabayMediaProvider({ apiKey: "test-key", fetchFn });
  const first = await firstProvider.resolveVideo(options);
  assert.equal(first.providerAssetId, "video:5");
  const secondProvider = new PixabayMediaProvider({ apiKey: "test-key", fetchFn });
  const second = await secondProvider.resolveVideo({
    ...options,
    excludeIds: ["video:2", "video:5"],
  });
  assert.equal(second.providerAssetId, "video:4");
  assert.equal(searchCount, 1);
});

test("semantic ranking compares only the first three trusted thumbnails", async () => {
  const entries = [
    { id: 1, thumbnail: "https://images.pexels.com/a.jpeg" },
    { id: 2, thumbnail: "https://cdn.pixabay.com/b.jpeg" },
    { id: 3, thumbnail: "http://127.0.0.1/private.jpeg" },
    { id: 4, thumbnail: "https://cdn.pixabay.com/outside-the-budget.jpeg" },
  ];
  const fetched = [];
  const ranked = await rerankStockThumbnails(entries, {
    query: "cherry blossoms",
    fetchFn: async (url, options) => {
      assert.equal(options.redirect, "error");
      fetched.push(url);
      return jpeg();
    },
    loadScorer: async () => async (query, images) => {
      assert.equal(query, "cherry blossoms");
      assert.equal(images.length, 2);
      assert.ok(images.every((image) => image.size === 256));
      return [3, 6];
    },
  });
  assert.deepEqual(fetched, [entries[0].thumbnail, entries[1].thumbnail]);
  assert.deepEqual(
    ranked.map(({ id }) => id),
    [2, 1, 3, 4],
  );
});

test("semantic ranking keeps metadata ordering when a thumbnail exceeds the download cap", async () => {
  const entries = [
    { thumbnail: "https://images.pexels.com/too-big.jpeg" },
    { thumbnail: "https://cdn.pixabay.com/b.jpeg" },
  ];
  const ranked = await rerankStockThumbnails(entries, {
    query: "cherry blossoms",
    fetchFn: async (url) =>
      url === entries[0].thumbnail
        ? new Response(new Uint8Array(1_048_577), { headers: { "content-type": "image/jpeg" } })
        : jpeg(),
    loadScorer: async () => async () =>
      assert.fail("A single preview cannot reorder the shortlist"),
  });
  assert.deepEqual(ranked, entries);
});
