// biome-ignore lint/complexity/noStaticOnlyClass: 对应浏览器原生 API 的声明（实例类型 + 静态方法）
declare class RestrictionTarget {
	static fromElement(element: Element): Promise<RestrictionTarget>;
}

declare interface MediaStreamTrack {
	restrictTo(target: RestrictionTarget | null): Promise<void>;
}

declare interface MediaTrackConstraints {
	cursor?: "always" | "motion" | "never";
}
