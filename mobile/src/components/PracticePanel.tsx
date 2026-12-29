import React, { useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, PanResponder, LayoutChangeEvent } from 'react-native';
import type { ViewInstance } from 'react-native';
import { colors, radii, spacing, numeric } from '../theme';
import { useI18n } from '../i18n/I18nContext';
import { instrumentSpec } from '../positionSize';

type L3 = { ar: string; en: string; ku: string };

const COPY = {
  title: { ar: 'وضع التدريب', en: 'Practice mode', ku: 'دۆخی ڕاهێنان' },
  hint: {
    ar: 'اسحب الشريط للعودة إلى أي نقطة في الماضي ثم شغّل الشموع وتدرّب بالشراء والبيع التجريبي',
    en: 'Drag the bar back to any point in the past, then play the candles and practise with paper buy/sell',
    ku: 'شریتەکە ڕابکێشە بۆ هەر خاڵێکی پێشوو، پاشان مۆمەکان کار پێبکە و ڕاهێنان بکە',
  },
  buy: { ar: 'شراء', en: 'Buy', ku: 'کڕین' },
  sell: { ar: 'بيع', en: 'Sell', ku: 'فرۆشتن' },
  close: { ar: 'إغلاق الصفقة', en: 'Close trade', ku: 'داخستنی مامەڵە' },
  exit: { ar: 'خروج', en: 'Exit', ku: 'دەرچوون' },
  open: { ar: 'مفتوحة', en: 'Open', ku: 'کراوە' },
  pips: { ar: 'نقطة', en: 'pips', ku: 'خاڵ' },
  trades: { ar: 'الصفقات', en: 'Trades', ku: 'مامەڵەکان' },
  win: { ar: 'الربح', en: 'Win', ku: 'سەرکەوتن' },
  total: { ar: 'المجموع', en: 'Total', ku: 'کۆی گشتی' },
  reset: { ar: 'تصفير', en: 'Reset', ku: 'سفرکردنەوە' },
  paper: { ar: 'تدريبي — ليس مالاً حقيقياً ولا نصيحة استثمارية', en: 'Practice only — not real money, not investment advice', ku: 'تەنها ڕاهێنانە — پارەی ڕاستەقینە نییە' },
} satisfies Record<string, L3>;

const SPEEDS = [1, 2, 5, 10] as const;

type Pos = { side: 'buy' | 'sell'; entry: number } | null;
type Done = { side: 'buy' | 'sell'; pips: number };

type Props = {
  symbol: string;
  /** replay close price at the current cut candle */
  price: number | null;
  /** 0..1 position of the replay head inside the loaded history */
  progress: number;
  playing: boolean;
  canBack: boolean;
  canFwd: boolean;
  speed: number;
  onSpeed: (s: number) => void;
  onPlay: () => void;
  onStep: (dir: 1 | -1) => void;
  onSeek: (frac: number) => void;
  onExit: () => void;
  compact?: boolean;
};

export function PracticePanel({ symbol, price, progress, playing, canBack, canFwd, speed, onSpeed, onPlay, onStep, onSeek, onExit, compact }: Props) {
  const { lang, rtl } = useI18n();
  const k: keyof L3 = lang === 'ar' ? 'ar' : lang === 'ku' ? 'ku' : 'en';
  const pip = useMemo(() => instrumentSpec(symbol)?.pipSize ?? 0.0001, [symbol]);
  const [pos, setPos] = useState<Pos>(null);
  const [done, setDone] = useState<Done[]>([]);
  const posRef = useRef<Pos>(null);
  posRef.current = pos;
  const priceRef = useRef(price);
  priceRef.current = price;

  // a different symbol starts a fresh practice session
  useEffect(() => {
    setPos(null);
    setDone([]);
  }, [symbol]);

  const pipsOf = (p: NonNullable<Pos>, now: number) => ((p.side === 'buy' ? now - p.entry : p.entry - now) / pip);

  const closeNow = () => {
    const p = posRef.current;
    const now = priceRef.current;
    if (!p || now == null) return;
    setDone((d) => [...d, { side: p.side, pips: pipsOf(p, now) }]);
    setPos(null);
  };

  const trade = (side: 'buy' | 'sell') => {
    const now = priceRef.current;
    if (now == null) return;
    const p = posRef.current;
    if (p && p.side === side) return;
    if (p) setDone((d) => [...d, { side: p.side, pips: pipsOf(p, now) }]);
    setPos({ side, entry: now });
  };

  // scrub bar: drag = jump the replay head
  const trackW = useRef(1);
  const trackX = useRef(0);
  const seekRef = useRef(onSeek);
  seekRef.current = onSeek;
  const pan = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponder: () => true,
        onPanResponderTerminationRequest: () => false,
        onPanResponderGrant: (e) => seekRef.current(Math.max(0, Math.min(1, e.nativeEvent.locationX / trackW.current))),
        onPanResponderMove: (e, g) => {
          // locationX is relative to the touched child on some platforms: use gesture offset from the start instead
          const x0 = g.x0 - trackX.current;
          seekRef.current(Math.max(0, Math.min(1, (x0 + g.dx) / trackW.current)));
        },
      }),
    []
  );
  const trackRef = useRef<ViewInstance>(null);
  const onTrackLayout = (e: LayoutChangeEvent) => {
    trackW.current = Math.max(1, e.nativeEvent.layout.width);
    trackRef.current?.measureInWindow?.((x) => {
      trackX.current = x;
    });
  };

  const floating = pos && price != null ? pipsOf(pos, price) : 0;
  const closed = done.reduce((a, d) => a + d.pips, 0);
  const wins = done.filter((d) => d.pips > 0).length;
  const total = closed + floating;
  const fmt = (n: number) => `${n >= 0 ? '+' : ''}${n.toFixed(1)}`;
  const col = (n: number) => (n > 0 ? colors.bull : n < 0 ? colors.bear : colors.textMuted);
  const dir = rtl ? ('row-reverse' as const) : ('row' as const);

  return (
    <View style={styles.box}>
      {compact ? null : (
        <View style={[styles.row, { flexDirection: dir }]}>
          <Text style={styles.title}>⏪ {COPY.title[k]}</Text>
          <View style={{ flex: 1 }} />
          <Pressable onPress={onExit} style={styles.exit} accessibilityRole="button" accessibilityLabel={COPY.exit[k]}>
            <Text style={styles.exitText}>✕ {COPY.exit[k]}</Text>
          </Pressable>
        </View>
      )}

      <View
        ref={trackRef}
        style={styles.track}
        onLayout={onTrackLayout}
        {...pan.panHandlers}
        accessibilityRole="adjustable"
      >
        <View style={[styles.fill, { width: `${Math.round(progress * 100)}%` }]} />
        <View style={[styles.knob, { left: `${Math.round(progress * 100)}%` }]} />
      </View>

      <View style={[styles.row, { flexDirection: dir }]}>
        <Pressable disabled={!canBack} onPress={() => onStep(-1)} style={[styles.btn, !canBack && styles.off]} accessibilityRole="button">
          <Text style={styles.btnText}>-1</Text>
        </Pressable>
        <Pressable onPress={onPlay} style={[styles.btn, styles.play, playing && styles.playOn]} accessibilityRole="button">
          <Text style={styles.btnText}>{playing ? '⏸' : '▶'}</Text>
        </Pressable>
        <Pressable disabled={!canFwd} onPress={() => onStep(1)} style={[styles.btn, !canFwd && styles.off]} accessibilityRole="button">
          <Text style={styles.btnText}>+1</Text>
        </Pressable>
        <Pressable
          onPress={() => onSpeed(SPEEDS[(Math.max(0, SPEEDS.indexOf(speed as (typeof SPEEDS)[number])) + 1) % SPEEDS.length]!)}
          style={[styles.spd, styles.spdOn]}
          accessibilityRole="button"
        >
          <Text style={[styles.spdText, styles.spdTextOn]}>{speed}×</Text>
        </Pressable>
        <View style={{ flex: 1 }} />
        {compact ? (
          <Pressable onPress={onExit} style={styles.exit} accessibilityRole="button" accessibilityLabel={COPY.exit[k]}>
            <Text style={styles.exitText}>✕</Text>
          </Pressable>
        ) : null}
      </View>

      <View style={[styles.row, { flexDirection: dir }]}>
        <Pressable onPress={() => trade('buy')} style={[styles.trade, { backgroundColor: colors.bull }]} accessibilityRole="button">
          <Text style={styles.tradeText}>{COPY.buy[k]}</Text>
        </Pressable>
        <Pressable onPress={() => trade('sell')} style={[styles.trade, { backgroundColor: colors.bear }]} accessibilityRole="button">
          <Text style={styles.tradeText}>{COPY.sell[k]}</Text>
        </Pressable>
        <Pressable onPress={closeNow} disabled={!pos} style={[styles.closeBtn, !pos && styles.off]} accessibilityRole="button">
          <Text style={styles.closeText}>{COPY.close[k]}</Text>
        </Pressable>
      </View>

      <View style={[styles.stats, { flexDirection: dir }]}>
        <Text style={styles.stat}>
          {pos ? `${pos.side === 'buy' ? COPY.buy[k] : COPY.sell[k]} · ${COPY.open[k]} ` : ''}
          {pos ? <Text style={{ color: col(floating) }}>{fmt(floating)} {COPY.pips[k]}</Text> : null}
        </Text>
        <Text style={styles.stat}>
          {COPY.trades[k]} {done.length}
          {done.length ? ` · ${COPY.win[k]} ${Math.round((wins / done.length) * 100)}%` : ''} · {COPY.total[k]}{' '}
          <Text style={{ color: col(total) }}>{fmt(total)}</Text>
        </Text>
        {done.length || pos ? (
          <Pressable
            onPress={() => {
              setDone([]);
              setPos(null);
            }}
            accessibilityRole="button"
          >
            <Text style={styles.reset}>{COPY.reset[k]}</Text>
          </Pressable>
        ) : null}
      </View>
      {compact && (done.length || pos) ? null : (
        <Text style={styles.note} numberOfLines={compact ? 1 : 2}>
          {done.length || pos ? COPY.paper[k] : COPY.hint[k]}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    backgroundColor: colors.bgElevated,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.accent,
    padding: spacing.sm,
    gap: 6,
    marginBottom: 4,
  },
  row: { alignItems: 'center', gap: 6 },
  title: { color: colors.text, fontSize: 13, fontWeight: '700' },
  exit: { borderRadius: 14, borderWidth: 1, borderColor: colors.border, paddingHorizontal: 10, paddingVertical: 4 },
  exitText: { color: colors.textMuted, fontSize: 11.5, fontWeight: '600' },
  track: { height: 22, justifyContent: 'center', backgroundColor: 'transparent' },
  fill: { position: 'absolute', left: 0, height: 4, borderRadius: 2, backgroundColor: colors.accent, opacity: 0.55 },
  knob: { position: 'absolute', width: 16, height: 16, marginLeft: -8, borderRadius: 8, backgroundColor: colors.accent, borderWidth: 2, borderColor: colors.bgElevated },
  btn: { minWidth: 38, height: 34, borderRadius: radii.sm, backgroundColor: colors.controlBg, alignItems: 'center', justifyContent: 'center' },
  play: { minWidth: 48 },
  playOn: { backgroundColor: colors.selectedFill, borderWidth: 1, borderColor: colors.accent },
  btnText: { ...numeric, color: colors.text, fontSize: 14, fontWeight: '700' },
  off: { opacity: 0.35 },
  speeds: { flexDirection: 'row', gap: 4, marginLeft: 6, marginRight: 6, flex: 1, justifyContent: 'flex-end' },
  spd: { paddingHorizontal: 10, height: 30, minWidth: 44, borderRadius: 14, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  spdOn: { backgroundColor: colors.selectedFill, borderColor: colors.accent },
  spdText: { ...numeric, color: colors.textMuted, fontSize: 11.5, fontWeight: '700' },
  spdTextOn: { color: colors.text },
  trade: { flex: 1, height: 34, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  tradeText: { color: '#06121F', fontSize: 14, fontWeight: '800' },
  closeBtn: { flex: 1.2, height: 34, borderRadius: radii.sm, borderWidth: 1, borderColor: colors.border, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.text, fontSize: 12, fontWeight: '600' },
  stats: { alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  stat: { ...numeric, color: colors.textMuted, fontSize: 11.5 },
  reset: { color: colors.accent, fontSize: 11.5, fontWeight: '600' },
  note: { color: colors.textDim, fontSize: 10.5 },
});
