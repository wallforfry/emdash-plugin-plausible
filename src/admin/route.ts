import type { Block, BlockResponse } from "@emdash-cms/blocks";
import { z } from "astro/zod";
import type { PluginContext } from "emdash";

import { loadConfig, loadStatsKey, statsSiteId } from "../settings.js";
import { StatsError } from "../stats/client.js";
import { isPeriod, type Period, PERIOD_LABELS } from "../stats/period.js";
import { cachedSiteToday, type CachedStats } from "../stats/cache.js";
import { breakdown, type ReportSource, summary, timeseries } from "../stats/reports.js";
import {
	breakdownTabs,
	chartBlock,
	dashboardLink,
	errorBanner,
	invalidSettingsNotice,
	PERIOD_ACTION,
	periodPicker,
	setupNotice,
	staleNotice,
	statsBlock,
} from "./blocks.js";

export const AUDIENCE_PAGE = "/";
export const AUDIENCE_WIDGET = "audience";

const WIDGET_PERIOD: Period = "7d";
const PAGE_PERIOD: Period = "30d";

const interactionSchema = z.discriminatedUnion("type", [
	z.object({ type: z.literal("page_load"), page: z.string() }),
	z.object({
		type: z.literal("block_action"),
		action_id: z.string(),
		value: z.unknown().optional(),
		page: z.string().optional(),
	}),
	z.object({ type: z.literal("form_submit"), action_id: z.string(), page: z.string().optional() }),
]);

type Interaction = z.infer<typeof interactionSchema>;

function isWidget(interaction: Interaction): boolean {
	return interaction.page === `widget:${AUDIENCE_WIDGET}`;
}

function requestedPeriod(interaction: Interaction): Period {
	if (isWidget(interaction)) return WIDGET_PERIOD;
	if (interaction.type === "block_action" && interaction.action_id === PERIOD_ACTION && isPeriod(interaction.value)) {
		return interaction.value;
	}
	return PAGE_PERIOD;
}

async function widgetBlocks(source: ReportSource): Promise<Block[]> {
	const [totals, points] = await Promise.all([summary(source, WIDGET_PERIOD), timeseries(source, WIDGET_PERIOD)]);
	return [statsBlock(totals), chartBlock(points, 180), { type: "context", text: PERIOD_LABELS[WIDGET_PERIOD] }];
}

async function pageBlocks(source: ReportSource, period: Period, host: string): Promise<Block[]> {
	const [totals, points, pages, sources, countries] = await Promise.all([
		summary(source, period),
		timeseries(source, period),
		breakdown(source, period, "pages"),
		breakdown(source, period, "sources"),
		breakdown(source, period, "countries"),
	]);
	return [
		{ type: "header", text: "Audience" },
		periodPicker(period),
		statsBlock(totals),
		chartBlock(points, 320),
		breakdownTabs({ pages, sources, countries }),
		dashboardLink(host, source.siteId),
	];
}

/** Block Kit route behind the Audience page and the dashboard widget. */
export async function audience(input: unknown, ctx: PluginContext, now: number): Promise<BlockResponse> {
	const parsed = interactionSchema.safeParse(input);
	if (!parsed.success) return { blocks: [] };
	const interaction = parsed.data;

	const result = await loadConfig(ctx.settings);
	if (result.status === "disabled") return { blocks: [setupNotice("domain")] };
	if (result.status === "invalid") return { blocks: [invalidSettingsNotice(result.issues)] };
	const { config } = result;
	const statsKey = await loadStatsKey(ctx.settings);
	if (statsKey.status === "missing") return { blocks: [setupNotice("apiKey")] };
	if (statsKey.status === "unreadable") {
		ctx.log.warn("The Stats API key cannot be decrypted with the current EMDASH_ENCRYPTION_KEY");
		return { blocks: [setupNotice("unreadableKey")] };
	}
	if (!ctx.http) return { blocks: [errorBanner("unavailable")] };

	const staleSince: number[] = [];
	const stats: CachedStats = {
		kv: ctx.kv,
		log: ctx.log,
		api: { http: ctx.http, host: config.host, apiKey: statsKey.key },
		now,
		onStale: (fetchedAt) => staleSince.push(fetchedAt),
	};
	const siteId = statsSiteId(config);
	const period = requestedPeriod(interaction);

	try {
		const source: ReportSource = { ...stats, siteId, today: await cachedSiteToday(stats, siteId) };
		const blocks = isWidget(interaction) ? await widgetBlocks(source) : await pageBlocks(source, period, config.host);
		return { blocks: staleSince.length > 0 ? [staleNotice(Math.min(...staleSince), now), ...blocks] : blocks };
	} catch (error) {
		if (!(error instanceof StatsError)) throw error;
		ctx.log.warn("Plausible Stats API query failed", { kind: error.kind, error: error.message });
		return { blocks: [errorBanner(error.kind, error.message)] };
	}
}
