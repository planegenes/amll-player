import type { LyricLine as CoreLyricLine } from "@applemusic-like-lyrics/core";

/** 前奏元数据逐行展示时，每行最多展示的时间（毫秒） */
export const PRE_ROLL_LINE_DURATION_MS = 400;

/**
 * 不参与「前奏显示」勾选列表的元数据键
 *
 * 这些键对应的信息已经在页面其他位置展示过，或者本身是数据标识，不适合作为前奏文字显示。
 */
export const PRE_ROLL_EXCLUDED_METADATA_KEYS: ReadonlySet<string> = new Set([
	// 各平台音乐 ID
	"ncmMusicId",
	"qqMusicId",
	"spotifyId",
	"appleMusicId",
	"isrc",
	// 创作者与歌词作者信息
	"songwriters",
	"ttmlAuthorGithub",
	"ttmlAuthorGithubLogin",
	// 歌曲自身信息
	"musicName",
	"artists",
	"album",
	// 歌词基础信息
	"language",
	"timingMode",
]);

/** 一个键及其所有取值（键相同即合并为一组） */
export interface PreRollMetadataGroup {
	key: string;
	values: string[];
}

/** 用户勾选的一条元数据（勾选粒度是「键 + 取值」） */
export interface PreRollMetadataSelection {
	key: string;
	value: string;
}

/**
 * 从 TTML 元数据表中筛出可以在前奏展示的分组
 *
 * 同一个键的多个取值已由解析器合并在同一项的 values 里。
 *
 * @param metadata `handleTTMLParsing` 返回的 `[键, 值数组]` 元数据列表
 */
export function getPreRollMetadataGroups(
	metadata: [string, string[]][] | undefined,
): PreRollMetadataGroup[] {
	if (!metadata || metadata.length === 0) return [];

	const groups: PreRollMetadataGroup[] = [];
	for (const [key, values] of metadata) {
		if (PRE_ROLL_EXCLUDED_METADATA_KEYS.has(key)) continue;
		const cleanedValues = values
			.map((value) => value.trim())
			.filter((value) => value.length > 0);
		if (cleanedValues.length === 0) continue;
		groups.push({ key, values: cleanedValues });
	}
	return groups;
}

/** 判断某条「键 + 取值」是否已勾选 */
export function isPreRollValueSelected(
	selections: PreRollMetadataSelection[] | undefined,
	key: string,
	value: string,
): boolean {
	if (!selections || selections.length === 0) return false;
	return selections.some(
		(selection) => selection.key === key && selection.value === value,
	);
}

/**
 * 按 TTML 中的顺序，挑出已勾选且仍然存在的「键 + 取值」
 *
 * 传入的勾选状态可能是旧 TTML 遗留的，这里只会保留分组里真实存在的取值。
 */
export function pickSelectedPreRollEntries(
	groups: PreRollMetadataGroup[],
	selections: PreRollMetadataSelection[] | undefined,
): PreRollMetadataSelection[] {
	if (!selections || selections.length === 0) return [];

	const entries: PreRollMetadataSelection[] = [];
	for (const group of groups) {
		for (const value of group.values) {
			if (isPreRollValueSelected(selections, group.key, value)) {
				entries.push({ key: group.key, value });
			}
		}
	}
	return entries;
}

/** 把一条「键 + 取值」格式化为一行文字，如 `作词：张三` */
export function formatPreRollMetadataText(
	key: string,
	value: string,
	separator = "：",
): string {
	return `${key}${separator}${value}`;
}

/** 取首行歌词的开始时间（毫秒）；没有歌词行时返回 0 */
export function getFirstLyricStartTime(lines: CoreLyricLine[]): number {
	let firstStartTime = Number.POSITIVE_INFINITY;
	for (const line of lines) {
		if (line.startTime < firstStartTime) firstStartTime = line.startTime;
	}
	if (!Number.isFinite(firstStartTime)) return 0;
	return Math.max(0, firstStartTime);
}

/** 构造一行只包含单个单词的合成歌词行 */
function createPreRollLine(
	text: string,
	startTime: number,
	endTime: number,
): CoreLyricLine {
	return {
		words: [
			{
				word: text,
				startTime,
				endTime,
				obscene: false,
			},
		],
		translatedLyric: "",
		romanLyric: "",
		startTime,
		endTime,
		isBG: false,
		isDuet: false,
	};
}

/**
 * 把条目按组数尽量均匀地分组，返回每组包含的条目下标
 *
 * 条目数无法整除时，多出来的条目从前往后每组多分一个。
 */
function distributeIntoGroups(total: number, groupCount: number): number[][] {
	const baseSize = Math.floor(total / groupCount);
	const remainder = total % groupCount;
	const groups: number[][] = [];
	let cursor = 0;
	for (let groupIndex = 0; groupIndex < groupCount; groupIndex++) {
		const size = baseSize + (groupIndex < remainder ? 1 : 0);
		const indices: number[] = [];
		for (let i = 0; i < size; i++) indices.push(cursor + i);
		groups.push(indices);
		cursor += size;
	}
	return groups;
}

/**
 * 根据勾选的元数据生成插入到歌词列表前面的合成歌词行
 *
 * 规则：
 * - 条目总时长（条目数 × 400ms）不超过首行歌词开始时间时，逐条依次展示，每条 400ms；
 * - 超过时，按 `floor(首行歌词开始时间 / 400)` 分组，组内各条目使用相同的起止时间
 *   （即同时出现、一起滚动），每组仍占 400ms；
 * - 连一组 400ms 都分不出来（首行歌词开始时间 < 400ms）时，所有条目都从 0ms 开始，
 *   一次性掠过。
 *
 * @param entries 勾选后需要展示的「键 + 取值」（顺序即展示顺序）
 * @param firstLyricStartTime 首行歌词的开始时间（毫秒）
 * @param separator 键与值之间的分隔符
 */
export function buildPreRollLyricLines(
	entries: PreRollMetadataSelection[],
	firstLyricStartTime: number,
	separator = "：",
): CoreLyricLine[] {
	if (entries.length === 0 || firstLyricStartTime <= 0) return [];

	const neededDuration = entries.length * PRE_ROLL_LINE_DURATION_MS;
	if (neededDuration <= firstLyricStartTime) {
		return entries.map((entry, index) =>
			createPreRollLine(
				formatPreRollMetadataText(entry.key, entry.value, separator),
				index * PRE_ROLL_LINE_DURATION_MS,
				(index + 1) * PRE_ROLL_LINE_DURATION_MS,
			),
		);
	}

	const groupCount = Math.floor(
		firstLyricStartTime / PRE_ROLL_LINE_DURATION_MS,
	);
	if (groupCount <= 0) {
		return entries.map((entry) =>
			createPreRollLine(
				formatPreRollMetadataText(entry.key, entry.value, separator),
				0,
				PRE_ROLL_LINE_DURATION_MS,
			),
		);
	}

	const lines: CoreLyricLine[] = [];
	const groups = distributeIntoGroups(entries.length, groupCount);
	for (let groupIndex = 0; groupIndex < groups.length; groupIndex++) {
		const startTime = groupIndex * PRE_ROLL_LINE_DURATION_MS;
		const endTime = (groupIndex + 1) * PRE_ROLL_LINE_DURATION_MS;
		for (const entryIndex of groups[groupIndex] ?? []) {
			const entry = entries[entryIndex];
			if (!entry) continue;
			lines.push(
				createPreRollLine(
					formatPreRollMetadataText(entry.key, entry.value, separator),
					startTime,
					endTime,
				),
			);
		}
	}
	return lines;
}
