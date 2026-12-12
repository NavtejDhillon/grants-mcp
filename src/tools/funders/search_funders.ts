import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ToolContext } from "../index.js";
import { ok, fail, dbFail, clip } from "../../lib/respond.js";
import { isRegion, isOrgType, DIFFICULTIES } from "../../lib/vocab.js";
import { regionOr, orgTypeOr } from "../../lib/filters.js";
import { queryWords, rankByQuery, matchesPurpose } from "../../lib/match.js";

const SUMMARY_COLUMNS =
  "slug,name,parent_org,description,typical_range,min_amount,max_amount,eligible_regions,eligible_types,eligible_purposes,difficulty,application_method,website_url";

interface FunderSummaryRow {
  slug: string;
  name: string;
  parent_org: string | null;
  description: string | null;
  typical_range: string | null;
  min_amount: number | null;
  max_amount: number | null;
  eligible_regions: string[] | null;
  eligible_types: string[] | null;
  eligible_purposes: string[] | null;
  difficulty: string | null;
  application_method: string | null;
  website_url: string | null;
  funder_priorities?: string | null;
}

// PostgREST returns at most this many rows per request.
const PAGE = 1000;

export function registerFundersSearchFunders(server: McpServer, ctx: ToolContext) {
  server.registerTool(
    "search_funders",
    {
      title: "Search grant funders",
      description:
        "Search New Zealand community grant funders. Returns up to 25 compact rows per call with a total count; use offset to page. Combine filters: query (words in any order, macrons optional), region (slug from list_filters), org_type, purpose keywords, max_amount in NZD, difficulty. With a query, the best matches come first. Use get_funder for the full profile of a result.",
      annotations: { title: "Search grant funders", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      inputSchema: {
        query: z.string().max(200).optional().describe("Words to look for in the funder's name and description, in any order; macrons and capitals do not matter. If no funder has every word, the closest matches are returned."),
        region: z.string().optional().describe("Region slug, e.g. tasman. Funders tagged national always match."),
        org_type: z.string().optional().describe("Applicant organisation type, e.g. charitable_trust"),
        purpose: z.string().max(100).optional().describe("Keyword matched against eligible purposes and priorities, e.g. youth, environment, marae"),
        max_amount: z.number().int().positive().optional().describe("Only funders whose minimum grant is at or below this NZD amount"),
        difficulty: z.enum(DIFFICULTIES).optional(),
        limit: z.number().int().min(1).max(25).default(10),
        offset: z.number().int().min(0).default(0),
      },
    },
    async (args) => {
      if (args.region && !isRegion(args.region)) {
        return fail(`Unknown region '${args.region}'. Call list_filters for valid slugs.`);
      }
      if (args.org_type && !isOrgType(args.org_type)) {
        return fail(`Unknown org_type '${args.org_type}'. Call list_filters for valid values.`);
      }

      const useQuery = Boolean(args.query && queryWords(args.query).length);
      const usePurpose = Boolean(args.purpose && queryWords(args.purpose, true).length);
      const textSearch = useQuery || usePurpose;

      // Filters the database applies. Free text (query, purpose) is matched in
      // memory below, so macrons, capitals and word order do not matter.
      const filtered = () => {
        let q = ctx.db
          .from("funders")
          .select(textSearch ? `${SUMMARY_COLUMNS},funder_priorities` : SUMMARY_COLUMNS, { count: "exact" })
          .eq("is_active", true);
        if (args.region) q = q.or(regionOr(args.region));
        if (args.org_type) q = q.or(orgTypeOr(args.org_type));
        if (args.max_amount) q = q.or(`min_amount.is.null,min_amount.lte.${args.max_amount}`);
        if (args.difficulty) q = q.eq("difficulty", args.difficulty);
        return q.order("name", { ascending: true });
      };

      let data: FunderSummaryRow[];
      let total: number;
      let note: string | undefined;

      if (!textSearch) {
        const page = await filtered()
          .range(args.offset, args.offset + args.limit - 1)
          .returns<FunderSummaryRow[]>();
        if (page.error) return dbFail("search_funders", page.error);
        data = page.data ?? [];
        total = page.count ?? data.length;
      } else {
        let all: FunderSummaryRow[] = [];
        for (let from = 0; ; from += PAGE) {
          const page = await filtered().range(from, from + PAGE - 1).returns<FunderSummaryRow[]>();
          if (page.error) return dbFail("search_funders", page.error);
          const batch = page.data ?? [];
          all = all.concat(batch);
          if (batch.length < PAGE) break;
        }
        if (usePurpose) all = all.filter((f) => matchesPurpose(f, args.purpose!));
        if (useQuery) {
          const ranked = rankByQuery(all, args.query!);
          all = ranked.rows;
          if (all.length && ranked.matchedWords < ranked.totalWords) {
            note = `No funder has every word of the query; the closest matches come first (best has ${ranked.matchedWords} of ${ranked.totalWords} words).`;
          }
        }
        total = all.length;
        data = all.slice(args.offset, args.offset + args.limit);
      }

      const rows = data.map((f) => ({
        slug: f.slug,
        name: f.name,
        parent_org: f.parent_org,
        description: clip(f.description, 300),
        typical_range: f.typical_range,
        min_amount: f.min_amount,
        max_amount: f.max_amount,
        eligible_regions: f.eligible_regions,
        eligible_types: f.eligible_types,
        eligible_purposes: f.eligible_purposes,
        difficulty: f.difficulty,
        application_method: f.application_method,
        website_url: f.website_url,
      }));
      const nextOffset = args.offset + rows.length;
      return ok({
        total,
        returned: rows.length,
        next_offset: nextOffset < total ? nextOffset : null,
        ...(note ? { note } : {}),
        funders: rows,
      });
    },
  );
}
