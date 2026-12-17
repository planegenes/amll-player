import {
	Box,
	Button,
	Callout,
	Checkbox,
	Flex,
	Select,
	Text,
	TextArea,
} from "@radix-ui/themes";
import { listen, TauriEvent } from "@tauri-apps/api/event";
import { readTextFile } from "@tauri-apps/plugin-fs";
import { useAtom } from "jotai";
import {
	type FC,
	useCallback,
	useContext,
	useEffect,
	useLayoutEffect,
	useMemo,
	useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";
import { ExtensionInjectPoint } from "../../components/ExtensionInjectPoint/index.tsx";
import { TTMLImportDialog } from "../../components/TTMLImportDialog/index.tsx";
import { preRollMetadataSelectionsAtom } from "../../states/appAtoms.ts";
import { db } from "../../utils/db-client.ts";
import {
	formatPreRollMetadataText,
	getPreRollMetadataGroups,
	isPreRollValueSelected,
	type PreRollMetadataSelection,
} from "../../utils/lyric-pre-roll.ts";
import { handleTTMLParsing } from "../../utils/ttml-parser.ts";
import { getLyricFormatFromExtension, Option } from "./common.tsx";
import { SongContext } from "./song-ctx.ts";

export const LyricTabContent: FC = () => {
	const song = useContext(SongContext);
	const [lyricFormat, setLyricFormat] = useState("none");
	const [lyricContent, setLyricContent] = useState("");
	const [translatedLyricContent, setTranslatedLyricContent] = useState("");
	const [romanLyricContent, setRomanLyricContent] = useState("");
	const [preRollSelectionsMap, setPreRollSelectionsMap] = useAtom(
		preRollMetadataSelectionsAtom,
	);
	const { t } = useTranslation();

	// 从已写入数据库的 TTML 中解析可选的元数据分组（同一个键的取值合并在同一组）
	const preRollGroups = useMemo(() => {
		if (song?.lyricFormat !== "ttml" || !song.lyric) return [];
		try {
			return getPreRollMetadataGroups(handleTTMLParsing(song.lyric).metadata);
		} catch (e) {
			console.warn("解析 TTML 元数据失败", e);
			return [];
		}
	}, [song?.lyric, song?.lyricFormat]);

	const selectedPreRollEntries = song
		? (preRollSelectionsMap[song.id] ?? [])
		: [];

	const togglePreRollValue = useCallback(
		(key: string, value: string, checked: boolean) => {
			if (!song) return;
			setPreRollSelectionsMap((prev) => {
				const current = prev[song.id] ?? [];
				let nextSelections: PreRollMetadataSelection[];
				if (checked) {
					nextSelections = isPreRollValueSelected(current, key, value)
						? current
						: [...current, { key, value }];
				} else {
					nextSelections = current.filter(
						(entry) => !(entry.key === key && entry.value === value),
					);
				}
				return { ...prev, [song.id]: nextSelections };
			});
		},
		[song, setPreRollSelectionsMap],
	);

	useLayoutEffect(() => {
		if (song) {
			setLyricFormat(song.lyricFormat);
			setLyricContent(song.lyric);
		} else {
			setLyricFormat("none");
			setLyricContent("");
		}
	}, [song]);

	useEffect(() => {
		const unlistenDrop = listen<{ paths: string[] }>(
			TauriEvent.DRAG_DROP,
			async (event) => {
				const path = event.payload.paths[0];
				if (!path) return;
				const format = getLyricFormatFromExtension(path);
				if (!format) return;
				try {
					const content = await readTextFile(path);
					setLyricFormat(format);
					setLyricContent(content);
					if (format === "ttml") {
						setTranslatedLyricContent("");
						setRomanLyricContent("");
					}
				} catch (e) {
					console.error("Failed to read lyric file:", e);
				}
			},
		);
		return () => {
			unlistenDrop.then((u) => u());
		};
	}, []);

	const importFromFile = useCallback((file: File) => {
		const format = getLyricFormatFromExtension(file.name);
		if (!format) return;
		const reader = new FileReader();
		reader.onload = () => {
			const content = reader.result as string;
			setLyricFormat(format);
			setLyricContent(content);
			if (format === "ttml") {
				setTranslatedLyricContent("");
				setRomanLyricContent("");
			}
		};
		reader.readAsText(file);
	}, []);

	const openLocalLyricFile = useCallback(() => {
		const input = document.createElement("input");
		input.type = "file";
		input.accept = ".lrc,.eslrc,.yrc,.qrc,.lys,.ttml";
		input.onchange = () => {
			const file = input.files?.[0];
			if (file) importFromFile(file);
		};
		input.click();
	}, [importFromFile]);

	const saveData = useCallback(
		async (
			saveLyricFormat: string,
			saveLyricContent: string,
			saveTranslatedLyricContent: string,
			saveRomanLyricContent: string,
		) => {
			if (song === undefined) return;
			if (saveLyricFormat === "none") {
				await db.songs.update(song.id, {
					lyricFormat: "none",
					lyric: "",
					translatedLrc: "",
					romanLrc: "",
				});
				setLyricFormat("none");
				setLyricContent("");
				setTranslatedLyricContent("");
				setRomanLyricContent("");
				return;
			}
			if (saveLyricFormat === "ttml") {
				await db.songs.update(song.id, {
					lyricFormat: "ttml",
					lyric: saveLyricContent,
					translatedLrc: "",
					romanLrc: "",
				});
				setLyricFormat("ttml");
				setLyricContent(saveLyricContent);
				setTranslatedLyricContent("");
				setRomanLyricContent("");
				return;
			}
			await db.songs.update(song.id, {
				lyricFormat: saveLyricFormat,
				lyric: saveLyricContent,
				translatedLrc: saveTranslatedLyricContent,
				romanLrc: saveRomanLyricContent,
			});
			setLyricFormat(saveLyricFormat);
			setLyricContent(saveLyricContent);
			setTranslatedLyricContent(saveTranslatedLyricContent);
			setRomanLyricContent(saveRomanLyricContent);
		},
		[song],
	);

	return (
		<div>
			<ExtensionInjectPoint injectPointName="page.song.tab.lyric.before" />
			<Flex direction="column" gap="4">
				<Option label={t("page.song.lyric.lyricFormatLabel", "歌词格式")}>
					<Select.Root
						defaultValue="none"
						value={lyricFormat}
						onValueChange={(v) => setLyricFormat(v)}
					>
						<Select.Trigger />
						<Select.Content>
							<Select.Item value="none">
								<Trans i18nKey="page.song.lyric.lyricFormat.none">无歌词</Trans>
							</Select.Item>
							<Select.Item value="lrc">
								<Trans i18nKey="page.song.lyric.lyricFormat.lrc">
									LyRiC 歌词
								</Trans>
							</Select.Item>
							<Select.Item value="eslrc">
								<Trans i18nKey="page.song.lyric.lyricFormat.eslrc">
									ESLyRiC 歌词
								</Trans>
							</Select.Item>
							<Select.Item value="yrc">
								<Trans i18nKey="page.song.lyric.lyricFormat.yrc">
									YRC 歌词
								</Trans>
							</Select.Item>
							<Select.Item value="qrc">
								<Trans i18nKey="page.song.lyric.lyricFormat.qrc">
									QRC 歌词
								</Trans>
							</Select.Item>
							<Select.Item value="lys">
								<Trans i18nKey="page.song.lyric.lyricFormat.lys">
									Lyricify Syllable 歌词
								</Trans>
							</Select.Item>
							<Select.Item value="ttml">
								<Trans i18nKey="page.song.lyric.lyricFormat.ttml">
									TTML 歌词
								</Trans>
							</Select.Item>
						</Select.Content>
					</Select.Root>
				</Option>
				{lyricFormat !== "none" && lyricFormat.length > 0 && (
					<>
						<Option label={t("page.song.lyric.lyricData", "歌词数据")}>
							<TextArea
								value={lyricContent}
								style={{
									minHeight: "10rem",
								}}
								onChange={(v) => setLyricContent(v.currentTarget.value)}
							/>
						</Option>

						{lyricFormat === "ttml" ? (
							<>
								<Callout.Root>
									<Callout.Text>
										<Trans i18nKey="page.song.lyric.ttmlLyricTip">
											TTML 歌词可同时包含翻译与音译数据。
										</Trans>
									</Callout.Text>
								</Callout.Root>
								{preRollGroups.length > 0 && (
									<Box>
										<Text as="div" size="2" weight="medium" mb="2">
											{t(
												"page.song.lyric.preRollMetadata.label",
												"前奏显示的元数据",
											)}
										</Text>
										<Callout.Root>
											<Callout.Text>
												<Trans i18nKey="page.song.lyric.preRollMetadata.tip">
													{
														"勾选的元数据会在歌词开始前逐行显示；每行停留时长可在「设置 → 歌词内容 → 前奏元数据」中调整（默认 1000 毫秒）。前奏时间不足时会分组同时显示或一次性掠过。"
													}
												</Trans>
											</Callout.Text>
										</Callout.Root>
										<Flex direction="column" gap="2" mt="2">
											{preRollGroups.map((group) => {
												// 只有一个取值时，键与取值合并成一行显示
												if (group.values.length === 1) {
													const value = group.values[0];
													return (
														<Text as="label" size="2" key={group.key}>
															<Flex gap="2" align="center">
																<Checkbox
																	checked={isPreRollValueSelected(
																		selectedPreRollEntries,
																		group.key,
																		value,
																	)}
																	onCheckedChange={(checked) =>
																		togglePreRollValue(
																			group.key,
																			value,
																			!!checked,
																		)
																	}
																/>
																{formatPreRollMetadataText(
																	group.key,
																	value,
																	t("bottom_lyric.customInfoSeparator", "："),
																)}
															</Flex>
														</Text>
													);
												}
												// 多个取值时，一级显示键（不带勾选框），二级逐个取值带勾选框
												return (
													<Box key={group.key}>
														<Text as="div" size="2" weight="medium">
															{group.key}
														</Text>
														<Flex direction="column" gap="2" mt="1" ml="4">
															{group.values.map((value, index) => (
																<Text
																	as="label"
																	size="2"
																	key={`${group.key}-${value}-${index}`}
																>
																	<Flex gap="2" align="center">
																		<Checkbox
																			checked={isPreRollValueSelected(
																				selectedPreRollEntries,
																				group.key,
																				value,
																			)}
																			onCheckedChange={(checked) =>
																				togglePreRollValue(
																					group.key,
																					value,
																					!!checked,
																				)
																			}
																		/>
																		{value}
																	</Flex>
																</Text>
															))}
														</Flex>
													</Box>
												);
											})}
										</Flex>
									</Box>
								)}
							</>
						) : (
							<>
								<Option
									label={t(
										"page.song.lyric.translationLyricData",
										"翻译歌词数据",
									)}
								>
									<Callout.Root>
										<Callout.Text>
											<Trans i18nKey="page.song.lyric.translationLyricDataTip">
												请提供 LyRiC
												格式的歌词数据，将会根据时间戳与一致或靠近的原文歌词配对成为译文
											</Trans>
										</Callout.Text>
									</Callout.Root>
									<TextArea
										value={translatedLyricContent}
										style={{
											minHeight: "10rem",
										}}
										onChange={(v) =>
											setTranslatedLyricContent(v.currentTarget.value)
										}
									/>
								</Option>

								<Option label="音译歌词数据">
									<Callout.Root>
										<Callout.Text>
											<Trans i18nKey="page.song.lyric.romanLyricDataTip">
												请提供 LyRiC
												格式的歌词数据，将会根据时间戳与一致或靠近的原文歌词配对成为音译
											</Trans>
										</Callout.Text>
									</Callout.Root>
									<TextArea
										value={romanLyricContent}
										style={{
											minHeight: "10rem",
										}}
										onChange={(v) =>
											setRomanLyricContent(v.currentTarget.value)
										}
									/>
								</Option>
							</>
						)}
					</>
				)}
				<TTMLImportDialog
					defaultValue={song ? `${song.songName}` : ""}
					onSelectedLyric={(ttmlContent) => {
						saveData("ttml", ttmlContent, "", "");
					}}
				/>
				<Button variant="soft" onClick={openLocalLyricFile}>
					<Trans i18nKey="page.song.lyric.importFromFile">
						从本地文件导入歌词
					</Trans>
				</Button>
			</Flex>
			<Button
				mt="4"
				onClick={() =>
					saveData(
						lyricFormat,
						lyricContent,
						translatedLyricContent,
						romanLyricContent,
					)
				}
			>
				<Trans i18nKey="common.dialog.save">保存</Trans>
			</Button>
			<ExtensionInjectPoint injectPointName="page.song.tab.lyric.after" />
		</div>
	);
};
