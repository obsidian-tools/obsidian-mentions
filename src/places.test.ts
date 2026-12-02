import assert from "node:assert/strict";
import { test } from "node:test";
import { describePlace, inFolderOrTagged, isPlaceNote, parseLocation, tagList } from "./places.ts";

test("tagList accepts lists and strings, strips #", () => {
	assert.deepEqual(tagList(["place", "#cafe"]), ["place", "cafe"]);
	assert.deepEqual(tagList("place, #cafe travel"), ["place", "cafe", "travel"]);
	assert.deepEqual(tagList(undefined), []);
	assert.deepEqual(tagList([1, null, ""]), []);
});

test("a note in top-level Places/ is a place", () => {
	assert.equal(isPlaceNote("Places/Blue Bottle.md", undefined), true);
	assert.equal(isPlaceNote("Places/Italy/Rome.md", undefined), true);
	assert.equal(isPlaceNote("Notes/Places/Rome.md", undefined), false);
	assert.equal(isPlaceNote("Placesish/Rome.md", undefined), false);
});

test("a note tagged place is a place, wherever it lives", () => {
	assert.equal(isPlaceNote("Travel/Rome.md", ["place"]), true);
	assert.equal(isPlaceNote("Travel/Rome.md", "#place"), true);
	assert.equal(isPlaceNote("Travel/Rome.md", ["places", "person"]), false);
});

test("only markdown notes count", () => {
	assert.equal(isPlaceNote("Places/map.canvas", undefined), false);
	assert.equal(isPlaceNote("Places/photo.png", ["place"]), false);
});

test("inFolderOrTagged works for people too", () => {
	assert.equal(inFolderOrTagged("People/Ada.md", undefined, "People", "person"), true);
	assert.equal(inFolderOrTagged("x/Ada.md", ["person"], "People", "person"), true);
	assert.equal(inFolderOrTagged("x/Ada.md", ["place"], "People", "person"), false);
});

test("parseLocation reads Map View's [lat, lng]", () => {
	assert.deepEqual(parseLocation([41.8905, 12.5127]), [41.8905, 12.5127]);
	assert.deepEqual(parseLocation(["41.8905", "12.5127"]), [41.8905, 12.5127]);
	assert.deepEqual(parseLocation("41.8905, 12.5127"), [41.8905, 12.5127]);
	assert.deepEqual(parseLocation([0, 0]), [0, 0]);
});

test("parseLocation rejects garbage", () => {
	assert.equal(parseLocation(undefined), null);
	assert.equal(parseLocation([41.8]), null);
	assert.equal(parseLocation([1, 2, 3]), null);
	assert.equal(parseLocation(["", ""]), null);
	assert.equal(parseLocation(["north", "east"]), null);
	assert.equal(parseLocation([91, 0]), null);
	assert.equal(parseLocation([0, -181]), null);
	assert.equal(parseLocation({ lat: 1, lng: 2 }), null);
});

test("describePlace prefers the address, then coordinates", () => {
	assert.equal(describePlace("  Via Merulana 1, Roma ", [41.89, 12.5]), "Via Merulana 1, Roma");
	assert.equal(describePlace(undefined, [41.890512, 12.512734]), "41.89051, 12.51273");
	assert.equal(describePlace("", null), null);
});
