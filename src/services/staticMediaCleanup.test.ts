import assert from "node:assert/strict";
import test from "node:test";
import { parseCloudinaryPublicId } from "./staticMediaCleanup";

test("parseCloudinaryPublicId extracts id from image upload URL", () => {
  assert.equal(
    parseCloudinaryPublicId(
      "https://res.cloudinary.com/dijjcel4y/image/upload/v1730000000/static-orders/abc123.jpg"
    ),
    "static-orders/abc123"
  );
});

test("parseCloudinaryPublicId extracts id from video (voice) upload URL", () => {
  assert.equal(
    parseCloudinaryPublicId(
      "https://res.cloudinary.com/dijjcel4y/video/upload/v1730000000/static-orders/voice/xyz.mp3"
    ),
    "static-orders/voice/xyz"
  );
});

test("parseCloudinaryPublicId handles URLs without a version segment", () => {
  assert.equal(
    parseCloudinaryPublicId(
      "https://res.cloudinary.com/dijjcel4y/image/upload/static-orders/photo.jpg"
    ),
    "static-orders/photo"
  );
});

test("parseCloudinaryPublicId returns null for non-Cloudinary URLs", () => {
  assert.equal(parseCloudinaryPublicId("https://example.com/images/photo.jpg"), null);
  assert.equal(parseCloudinaryPublicId("not a url"), null);
});
