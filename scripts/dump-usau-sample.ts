import { writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";

const DEFAULT_SCHEDULE_URL =
  "https://play.usaultimate.org/events/2026-D-I-College-Championships/schedule/Men/CollegeMen/";

const FIXTURE_DIR = "tests/fixtures";
const SCHEDULE_PATH = `${FIXTURE_DIR}/usau-2026-mens-schedule.html`;
const MATCH_REPORT_PATH = `${FIXTURE_DIR}/usau-2026-match-report.html`;

async function fetchText(url: string) {
  const response = await fetch(url, {
    headers: {
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
      accept: "text/html,application/xhtml+xml",
    },
  });
  if (!response.ok) {
    throw new Error(`Fetch failed for ${url}: ${response.status} ${response.statusText}`);
  }
  return response.text();
}

async function writeFixture(path: string, body: string) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, body, "utf8");
  console.log(`Wrote ${path} (${body.length.toLocaleString()} bytes)`);
}

function findFirstMatchReportUrl(html: string, baseUrl: string): string | undefined {
  const match = html.match(/href="([^"]*match_report[^"]*EventGameId=[^"]+)"/i);
  if (!match) return undefined;
  const href = match[1].replace(/&amp;/g, "&");
  try {
    return new URL(href, baseUrl).toString();
  } catch {
    return undefined;
  }
}

async function main() {
  const scheduleUrl = process.argv[2] ?? DEFAULT_SCHEDULE_URL;
  console.log(`Fetching schedule: ${scheduleUrl}`);
  const scheduleHtml = await fetchText(scheduleUrl);
  await writeFixture(SCHEDULE_PATH, scheduleHtml);

  const matchReportUrl = findFirstMatchReportUrl(scheduleHtml, scheduleUrl);
  if (matchReportUrl) {
    console.log(`Fetching match report: ${matchReportUrl}`);
    const matchReportHtml = await fetchText(matchReportUrl);
    await writeFixture(MATCH_REPORT_PATH, matchReportHtml);
  } else {
    console.warn("No match_report link found on schedule page — skipping match-report fixture.");
  }

  console.log("\nDone. Commit and push:");
  console.log(`  git add ${SCHEDULE_PATH}${matchReportUrl ? ` ${MATCH_REPORT_PATH}` : ""}`);
  console.log(`  git commit -m \"add USAU 2026 fixtures for scraper work\"`);
  console.log(`  git push`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
