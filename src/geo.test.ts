import assert from "node:assert/strict";
import { test } from "node:test";
import { distanceMeters, formatDistance, ipPlace, matchesHereQuery, nearestPlace, nominatimPlace, placeNoteContent, safeFileName } from "./geo.ts";

test("distanceMeters: zero, short and long distances", () => {
	assert.equal(distanceMeters([41.9, 12.5], [41.9, 12.5]), 0);
	// 0.001° of latitude is ~111 m everywhere.
	assert.ok(Math.abs(distanceMeters([41.9, 12.5], [41.901, 12.5]) - 111.2) < 0.5);
	// Rome → Milan is ~477 km.
	const d = distanceMeters([41.9028, 12.4964], [45.4642, 9.19]);
	assert.ok(d > 470_000 && d < 485_000, String(d));
	// Across the antimeridian.
	assert.ok(distanceMeters([0, 179.9995], [0, -179.9995]) < 120);
});

test("nearestPlace picks the closest one within the radius", () => {
	const here: [number, number] = [41.9, 12.5];
	const near = { name: "near", location: [41.9005, 12.5] as [number, number] }; // ~56 m
	const nearer = { name: "nearer", location: [41.9002, 12.5] as [number, number] }; // ~22 m
	const far = { name: "far", location: [41.91, 12.5] as [number, number] }; // ~1.1 km
	assert.equal(nearestPlace(here, [near, far, nearer], 150)?.name, "nearer");
	assert.equal(nearestPlace(here, [far], 150), null);
	assert.equal(nearestPlace(here, [], 150), null);
	assert.equal(nearestPlace(here, [near], 50), null);
	assert.ok(Math.round(nearestPlace(here, [near], 150)?.distance ?? 0) === 56);
});

test("formatDistance", () => {
	assert.equal(formatDistance(42.4), "42 m");
	assert.equal(formatDistance(1234), "1.2 km");
});

test("matchesHereQuery", () => {
	for (const q of ["", "h", "he", "here", "HERE", "cur", "current loc", "loc", "location", "my", "where am", "near"]) assert.ok(matchesHereQuery(q), q);
	for (const q of ["hello", "x", "bob", "heres", "today", "lo cation"]) assert.ok(!matchesHereQuery(q), q);
});

test("nominatimPlace names a venue with its city", () => {
	const g = nominatimPlace({
		name: "Blue Bottle Coffee",
		address: { amenity: "Blue Bottle Coffee", house_number: "300", road: "Webster Street", city: "Oakland", state: "California", postcode: "94607", country: "United States", country_code: "us" },
	});
	assert.deepEqual(g, { name: "Blue Bottle Coffee, Oakland", address: "300 Webster Street, 94607 Oakland, California, United States" });
});

test("nominatimPlace falls back to the street address (number order by country)", () => {
	const it = nominatimPlace({
		name: "",
		address: { road: "Via Severino Grattoni", house_number: "5", quarter: "Esquilino", city: "Roma", state: "Lazio", postcode: "00182", country: "Italia", country_code: "it" },
	});
	assert.deepEqual(it, { name: "Via Severino Grattoni 5, Roma", address: "Via Severino Grattoni 5, 00182 Roma, Lazio, Italia" });
	const us = nominatimPlace({ name: "Main Street", address: { road: "Main Street", house_number: "123", town: "Springfield", country_code: "us" } });
	assert.equal(us?.name, "123 Main Street, Springfield");
});

test("nominatimPlace without a street uses the area, and rejects errors", () => {
	assert.equal(nominatimPlace({ address: { suburb: "Trastevere", city: "Roma" } })?.name, "Trastevere, Roma");
	assert.equal(nominatimPlace({ address: { city: "Roma" } })?.name, "Roma");
	assert.equal(nominatimPlace({ display_name: "Somewhere, Far, Away" })?.name, "Somewhere, Far");
	assert.equal(nominatimPlace({ error: "Unable to geocode" }), null);
	assert.equal(nominatimPlace({}), null);
	assert.equal(nominatimPlace(null), null);
	assert.equal(nominatimPlace("<html>"), null);
});

test("ipPlace reads get.geojs.io", () => {
	assert.deepEqual(ipPlace({ latitude: "41.8905", longitude: "12.5127", city: "Rome", region: "Lazio", country: "Italy" }), {
		name: "Rome",
		address: "Rome, Lazio, Italy",
		location: [41.8905, 12.5127],
	});
	assert.equal(ipPlace({ latitude: "x", longitude: "1", city: "Rome" }), null);
	assert.equal(ipPlace({ city: "Rome" }), null);
	assert.equal(ipPlace({ latitude: "1", longitude: "2" }), null);
});

test("safeFileName strips characters Obsidian can't use", () => {
	assert.equal(safeFileName("Bar #1: The [Best] / Worst?"), "Bar 1 The Best Worst");
	assert.equal(safeFileName("..hidden"), "hidden");
	assert.equal(safeFileName("   "), "Untitled place");
	assert.equal(safeFileName("x".repeat(150)).length, 100);
});

test("placeNoteContent writes Map View-style frontmatter", () => {
	assert.equal(
		placeNoteContent({ location: [41.918282815, 12.484350475], address: 'Via "Roma" 1: Roma' }),
		'---\ntags: [place]\nlocation: [41.918283, 12.48435]\naddress: "Via \\"Roma\\" 1: Roma"\n---\n',
	);
	assert.equal(placeNoteContent({ location: [1, 2], address: null, approximate: true }), "---\ntags: [place]\nlocation: [1, 2]\napproximate: true\n---\n");
});
