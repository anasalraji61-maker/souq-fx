import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChartScrollLockContext } from '../chart/scrollLock';
import { useNavigation, useRoute } from '@react-navigation/native';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  useWindowDimensions,
  StatusBar,
  Pressable,
  RefreshControl,
  Platform,
  Modal,
  ActivityIndicator,
} from 'react-native';
import type { ViewInstance, ScrollViewInstance } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, spacing, radii, buttons, numeric } from '../theme';
import { api, type ChartSeries } from '../api';
import { isNotOfferedSymbol } from '../providerSymbols';
import { ChartFrame } from '../components/ChartFrame';
import {
  ProviderUnavailableNotice,
  loadingSeries,
  serverUnreachableSeries,
  seriesHasNoRealData,
} from '../components/ProviderUnavailableNotice';
import {
  FrameSizedGrid,
  type FrameLayoutCount,
  type FrameLayoutShape,
} from '../components/FrameSizedGrid';
import { FocusChartModal } from '../components/FocusChartModal';
import { WatchlistPanel } from '../components/WatchlistPanel';
import { MatrixBottomDock, type DockTabId } from '../components/MatrixBottomDock';
import { QuadChartModal } from '../components/QuadChartModal';
import {
  LeftDrawRail,
  RightPanelRail,
  type MatrixLensId,
} from '../components/MatrixEdgeRails';
import { MatrixSidePanel, type EdgePanelId } from '../components/MatrixSidePanel';
import { TimeframeBar } from '../components/TimeframeBar';
import { useMultiLiveTicks } from '../hooks/useMultiLiveTicks';
import { WATCHLIST } from '../chart/watchlist';
import { ensureWatchlistLoaded, subscribeWatchlist } from '../chart/watchlistStore';
import { useDailyRefs } from '../chart/dailyRefStore';
import { dailyChange, formatPct, freshTickRefPrice, isVerifiedTickKind, pctDirection } from '../chart/dailyChange';
import { ltr } from '../chart/bidi';
import { DEFAULT_LAYOUT } from '../chart/layoutStore';
import { formatPrice } from '../chart/math';
import { chartPipSpec } from '../chart/pipSpec';
import { pipUnit } from '../chart/measureReadout';
import { formatPriceDiff } from '../chart/indicators/utils';
import { liveEntryQuoteState, quoteBookValid, quoteSpreadPips, serverClockOffsetMs } from '../positionSize';
import {
  armedText,
  createChartAlert,
  seriesRefPrice,
  type ChartAlertOrigin,
} from '../chart/alertFromChart';
import { playSoftClick } from '../audio/playSoftClick';
import { notify } from '../chart/confirmDestructive';
import { cachedChartSeries, rememberChartSeries } from '../hooks/chartSeriesCache';
import { MatrixChart, type SyncTimeWindow } from '../chart/MatrixChart';
import { headerChangePct, livePriceForChart } from '../chart/liveSeries';
import {
  provenanceLabel,
  tickStatusLabel,
  normalizeProvenance,
  isSyntheticProvenance,
  isRealQuote,
  serverNowSec,
} from '../chart/dataSource';
import { marketStatusLabel } from '../chart/marketHours';
import { useTickFreshnessClock } from '../hooks/useTickFreshnessClock';
import {
  DEFAULT_PAN_SPEED,
  clampPanSpeed,
  loadPanSpeed,
  savePanSpeed,
  type PanSpeedPercent,
} from '../chart/panSpeed';
import { PanSpeedSlider, CruiseSpeedMark } from '../components/PanSpeedSlider';
import { SymbolPairMenu } from '../components/SymbolPairMenu';
import {
  CHART_KINDS,
  type ChartKind,
  type DrawTool,
  type IndicatorId,
} from '../chart/types';
import { loadTemplates } from '../chart/chartTemplateStore';
import {
  DEFAULT_FRAME_TIMEFRAMES,
  TIMEFRAMES,
  isTimeframe,
  shadowBarsNeeded,
  type Timeframe,
} from '../timeframes';
import { useI18n } from '../i18n/I18nContext';
import { localizedChartKinds } from '../chart/typeLabels';
import { NewsRiskBanner } from '../components/NewsRiskBanner';

const PREFS_KEY = 'matrix.frameTimeframes.v1';
const SYMBOLS_KEY = 'matrix.frameSymbols.v1';
const LAYOUT_COUNT_KEY = 'matrix.home.layoutCount.v1';
const LAYOUT_SHAPE_KEY = 'matrix.home.layoutShape.v1';
const TIME_SYNC_KEY = 'matrix.home.timeSync.v1';
const DXY_TF_KEY = 'matrix.home.dxyTf.v1';
/** خانة ظلّ جُلبت قبل أقلّ من هذا ⇒ تُعاد كما هي حين يُعاد تشغيل التأثير لسبب لا يخصّها (الاستطلاع كل 90ث يجلبها). */
const SHADOW_REUSE_MS = 60_000;
const DXY_SYMBOL_KEY = 'matrix.home.dxySymbol.v1';
/**
 * رمز الخانة الرئيسية (الأكبر) قبل أن يختار المتداول غيره. كان «DXY» — والمزوّد لا يقدّمه (قرار أنس ٢) ⇒ أوّل ما يراه
 * مستخدم جديد، في أعلى عنصر صوتاً على الشاشة، لوحة «غير متاح». USDJPY لا يكرّر خانات `DEFAULT_LAYOUT` (EURUSD/GBPUSD/XAUUSD).
 * اختيارٌ محفوظ (حتى DXY) يُحترم كما هو. **المعرّف `'DXY'` للخانة نفسها** (الترتيب/المزامنة) اسمٌ لا رمز، ويبقى.
 * نسخة مطابقة: `DEFAULT_HERO_SYMBOL` في `ToolsScreen.tsx`.
 */
const DEFAULT_HERO_SYMBOL = 'USDJPY';
/**
 * قائمة المتابعة بلا سعر احتياطي: كانت `MOCK_BASES` (أسعار 2024 — EURUSD 1.0854 والسوق ~1.17، و«DXY 104.25») تُعرض
 * بكل صفّ قبل أوّل تيك، موسومةً «افتراضي» بخطّ صغير. قرار أنس ٢: لا رقم مختلَق بموضع سعر، ولا DXY برقم تجريبي. الصفّ
 * بلا تيك يعرض «—» (`WatchlistPanel`). ثابتٌ بالوحدة لا `{}` بالعرض كي لا يتغيّر مرجعه كل إطار.
 */
const NO_PRICE_BASES: Record<string, number> = {};
const SHADOW_SECONDARY_KEY = 'matrix.home.shadowSlots.v2';
const SHADOW_ENABLED_KEY = 'matrix.home.shadowEnabled.v1';
/** chart-r121a: مؤشّرات الطرفية (ما يعرضه الشارت فعلاً) — كانت تضيع بكل إعادة فتح */
const INDICATORS_KEY = 'matrix.home.indicators.v1';
/** نوع الشارت والعدسة: الطرفية تمرّرهما دائماً (`'candles'`/`'clean'`) فكان قالب الشارت لا يطبّقهما (`!initialKind`)، وهيكن
 *  المختار بالشريط يعود شموعاً بكل إعادة فتح */
const KIND_KEY = 'matrix.home.chartKind.v1';
const LENS_KEY = 'matrix.home.lens.v1';
const LENS_IDS: readonly MatrixLensId[] = ['clean', 'structure', 'momentum', 'liquidity'];
/** سرعة السحب يحفظها `savePanSpeed` بمفتاحه — هذا وسمٌ لحارس القراءة فقط. */
const PAN_SPEED_TOUCH = 'panSpeed';
const SHADOW_SLOT_TAGS = ['s', 'm', 'b'] as const;
type ShadowSlots = [Timeframe, Timeframe, Timeframe];
type ShadowEnabled = [boolean, boolean, boolean];
const DEFAULT_SHADOW_SLOTS: ShadowSlots = ['5m', '30m', '1H'];
const DEFAULT_SHADOW_ENABLED: ShadowEnabled = [true, true, true];


/**
 * إطار **قبل** أول ردّ (الحالة الابتدائية فقط). tools81: كان بذرة `mockSeries` «تجريبي» حول أسعار 2024 حتى يصل الردّ —
 * وبلا شبكة حتى مهلة الطلب. الآن `loadingSeries` (ui `ce58542`) ⇒ `ChartFrame` يعرض دوّاراً و«جارٍ التحميل». رمز لا يقدّمه
 * المزوّد (launch119) يبقى سلسلته الفارغة نفسها التي يرسلها الخادم ⇒ الإشعار فوراً.
 */
function bootFrame(symbol: string, tf: Timeframe): ChartSeries {
  const loading = loadingSeries(symbol, tf);
  if (!isNotOfferedSymbol(symbol)) return loading;
  return {
    ...loading,
    data_source: { ...loading.data_source, unavailable_reason: 'not_offered_by_provider' } as ChartSeries['data_source'],
  };
}

/**
 * launch121: فشل الطلب نفسه (بلا إنترنت/الخادم متوقّف) وليس في الذاكرة شيء — كان يرسم `mockSeries` حول أسعار 2024
 * (EURUSD 1.0854) موسومة «تجريبي»، أوّل ما يراه مستخدم جديد بلا شبكة. الآن `candles: []` بسببٍ تطبيقيّ
 * `server_unreachable` ⇒ `ProviderUnavailableNotice` (نصّ `chartServerUnreachable*`) لا شموع ولا سعر. DXY يبقى
 * `not_offered_by_provider`: الخادم نفسه لا يملك له شمعة، فعودة الاتصال لا تغيّر شيئاً.
 */
function offlineFrame(symbol: string, tf: Timeframe): ChartSeries {
  const notOffered = isNotOfferedSymbol(symbol);
  return {
    symbol,
    timeframe: tf,
    candles: [],
    change_pct: null,
    last: null,
    data_source: {
      kind: 'unavailable',
      as_of: Date.now() / 1000,
      channel: 'app',
      unavailable_reason: notOffered ? 'not_offered_by_provider' : 'server_unreachable',
    } as ChartSeries['data_source'],
  };
}

/**
 * ذاكرة جلسة لشموع (رمز، فريم) **مشتركة** مع التركيز والرباعي (`hooks/chartSeriesCache`، 5 دقائق — ui59a): تبديل فريم/رمز
 * كان يُبقي شموع الفريم السابق معروضة **تحت اسم الفريم الجديد** حتى يصل الجلب (15m موسومة 1H)، والرجوع لفريم فُتح قبل
 * ثوانٍ = جولة انتظار كاملة. الآن آخر سلسلة حقيقية لنفس (الرمز، الفريم) تُعرض فوراً والجلب يستبدلها؛ وفشل الجلب يُبقيها
 * بدل شموع وهمية. وفتح التركيز على رمز/فريم ظاهر بإطار الطرفية فوري (كانت ذاكرة الطرفية منفصلة فيعيد التركيز الجلب).
 * لا تُخزَّن السلاسل التجريبية ولا «غير المتاحة».
 */
const cachedSeries = (sym: string, tf: Timeframe): ChartSeries | null => cachedChartSeries(sym, tf);
// chart-r66: انقطاع قصير للمزوّد ⇒ الخادم يردّ بشموع تجريبية بأسعار أخرى؛ الحقيقية المخزّنة لنفس (الرمز، الفريم) تبقى
// (`rememberChartSeries`). كل المستدعين (الاستطلاع، الشارت الرئيسي، تبديل رمز/فريم) يمرّون من هنا.
async function fetchSeries(sym: string, tf: Timeframe): Promise<ChartSeries> {
  return rememberChartSeries(sym, tf, await api.chart(sym, tf));
}

export function TerminalScreen() {
  const { t, rtl, lang } = useI18n();
  const align = rtl ? ('right' as const) : ('left' as const);
  const SHADOW_SLOT_LABELS = useMemo(
    () =>
      [t.termShadowSizeSmall, t.termShadowSizeMedium, t.termShadowSizeBig].map(
        (w, i) => `${w} ${SHADOW_SLOT_TAGS[i]}`
      ) as [string, string, string],
    [t]
  );
  const { width, height } = useWindowDimensions();
  const phone = width < 700;
  const narrowWatch = width < 1100;
  const desktopChartHeight = Math.max(320, Math.min(720, height - 330));

  const [dxy, setDxy] = useState<ChartSeries>(() => bootFrame(DEFAULT_HERO_SYMBOL, '15m'));
  const [frames, setFrames] = useState<ChartSeries[]>(() =>
    DEFAULT_LAYOUT.frameSymbols.map((s, i) =>
      bootFrame(s, DEFAULT_FRAME_TIMEFRAMES[i])
    )
  );
  const [frameSymbols, setFrameSymbols] = useState<[string, string, string]>(
    DEFAULT_LAYOUT.frameSymbols
  );
  const [frameTfs, setFrameTfs] = useState<Timeframe[]>([...DEFAULT_FRAME_TIMEFRAMES]);
  const [dxyTf, setDxyTf] = useState<Timeframe>('15m');
  const [heroSymbol, setHeroSymbol] = useState(DEFAULT_HERO_SYMBOL);
  const [prefsReady, setPrefsReady] = useState(false);
  // مفاتيح غيّرها المتداول **قبل** أن تنتهي قراءة التفضيلات (عشر قراءات متتالية، بدء بارد على أندرويد): القراءة تتخطّاها —
  // كان فريمٌ/رمزٌ/تخطيطٌ نُقر تحت إصبعه يُدهَس بالمحفوظ (كحارس `tabTouchedRef` بشاشة الأدوات)
  const prefsTouchedRef = useRef(new Set<string>());
  const touchPref = (...keys: string[]) => {
    for (const k of keys) prefsTouchedRef.current.add(k);
  };
  // قوائم الإطارات الثلاثة (رموز/فريمات) تُعدَّل خانةً خانة: نقرة على إطار 1 قبل قراءة القائمة كانت تكتب [الجديد، افتراضي، افتراضي]
  // وتُعلّم المفتاح كلّه ⇒ رمزا/فريما الإطارين الآخرين المحفوظان يضيعان للأبد. الآن تُحفظ الخانة وحدها هنا، والقراءة تدمجها
  // فوق المحفوظ ثم تكتب — ولا كتابة قبل القراءة
  const slotEditsRef = useRef(new Map<string, Map<number, string>>());
  const slotsReadRef = useRef(new Set<string>());
  const slotPending = (key: string) => !slotsReadRef.current.has(key) && !prefsTouchedRef.current.has(key);
  const noteSlotEdit = (key: string, slot: number, value: string) => {
    const m = slotEditsRef.current.get(key) ?? new Map<number, string>();
    m.set(slot, value);
    slotEditsRef.current.set(key, m);
  };
  // chart-r74b: الاستطلاع الدوري يقرأ الرموز/الفريمات الحالية من مراجع لا من تبعيات التأثير — كان كل تبديل فريم/رمز إطار
  // يعيد تشغيل التأثير فيجلب الخانات الأربعة (5 طلبات لكل ضغطة من حدّ المزوّد)، ويصفّر مؤقّت 90ث، ويرفع عدّاد كل إطار
  // فيُرمى ردّ التبديل السريع وينتظر الإطار أبطأ الأربعة. التبديلات تجلب خانتها وحدها (`changeFrameTf`…).
  const frameSymbolsRef = useRef(frameSymbols);
  frameSymbolsRef.current = frameSymbols;
  const frameTfsRef = useRef(frameTfs);
  frameTfsRef.current = frameTfs;
  const dxyTfRef = useRef(dxyTf);
  dxyTfRef.current = dxyTf;
  const heroSymbolRef = useRef(heroSymbol);
  heroSymbolRef.current = heroSymbol;
  // تطبيق تخطيط محفوظ يغيّر رموز/فريمات الإطارات الثلاثة دفعة واحدة بلا جلب خاص به ⇒ يطلب جولة كاملة صراحةً.
  const [framesReloadTick, setFramesReloadTick] = useState(0);

  const [symbol, setSymbol] = useState('EURUSD');
  const [tf, setTf] = useState<Timeframe>('15m');
  // الشموع موسومة بـ(الرمز|الفريم) الذي جُلبت له: ردٌّ متأخر لرمز سابق (↺/السحب بلا حارس، تبديل بلا ذاكرة) كان يُعرض
  // تحت الرمز الجديد حتى الجلب التالي (90ث) — شموع EURUSD وسعرها ونسبتها تحت USDJPY. الآن ما لا يطابق = لا شموع.
  const [chart, setChart] = useState<{ key: string; s: ChartSeries } | null>(null);
  const chartKey = `${symbol}|${tf}`;
  const chartKeyRef = useRef(chartKey);
  chartKeyRef.current = chartKey;
  // chart-r56: الذاكرة تُقرأ أثناء الرسم لا بعد التأثير — وإلا إطارٌ واحد بلا شموع (مؤشّر التحميل) يهدم الشارت حتى مع الكاش.
  const series = chart && chart.key === chartKey ? chart.s : cachedSeries(symbol, tf);
  const [refreshing, setRefreshing] = useState(false);
  // launch133: حالة الخادم لكل خانة (hero/f0..f2/chart) — `false` البدائية كانت تُظهر «لا اتصال» طوال أوّل تحميل،
  // وفشل خانة واحدة كان يُسقط الرأس رغم نجاح البقية. null = لا نتيجة بعد ⇒ لا وسم؛ متّصل إن نجحت خانة واحدة على الأقل.
  const [slotOk, setSlotOk] = useState<Record<string, boolean>>({});
  const markSlots = useCallback((next: Record<string, boolean>) => setSlotOk((prev) => ({ ...prev, ...next })), []);
  const [quote, setQuote] = useState<{ bid: number | null; ask: number | null } | null>(null);

  const [lens, setLens] = useState<MatrixLensId>('clean');
  const [tool, setTool] = useState<DrawTool>('none');
  const [kind, setKind] = useState<ChartKind>('candles');
  const [indicators, setIndicators] = useState<IndicatorId[]>([]);
  // chart-r121a: قائمة الطرفية = ما يرسمه الشارت فعلاً (`onIndicatorsChange`: زرّ، عدسة، قالب) لا ما نُقر باللوحة وحدها — كان
  // قالب RSI+MACD يُرسم واللوحة تقول «مطفأ»، وأوّل نقرة «بولنجر» ⇒ ['bb'] تمحوهما. تُحفظ بعد قراءة المحفوظ فقط: القالب يُبلَّغ
  // عند التركيب قبل انتهاء القراءة، فكان سيدهس اختيار المتداول المحفوظ بمؤشّرات القالب
  const indicatorsReadRef = useRef(false);
  const applyIndicators = useCallback((next: IndicatorId[], byUser: boolean) => {
    if (byUser) touchPref(INDICATORS_KEY);
    setIndicators((prev) => (prev.join(',') === next.join(',') ? prev : next));
    if (!indicatorsReadRef.current && !byUser) return;
    AsyncStorage.setItem(INDICATORS_KEY, JSON.stringify(next)).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `touchPref` يكتب مرجعاً ثابتاً
  }, []);
  const onChartIndicators = useCallback((ids: IndicatorId[]) => applyIndicators(ids, false), [applyIndicators]);
  const pickKind = useCallback((next: ChartKind) => {
    touchPref(KIND_KEY);
    setKind(next);
    AsyncStorage.setItem(KIND_KEY, next).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `touchPref` يكتب مرجعاً ثابتاً
  }, []);
  const pickLens = useCallback((next: MatrixLensId) => {
    touchPref(LENS_KEY);
    setLens(next);
    AsyncStorage.setItem(LENS_KEY, next).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `touchPref` يكتب مرجعاً ثابتاً
  }, []);
  useEffect(() => {
    let alive = true;
    const read = (key: string) => AsyncStorage.getItem(key).catch(() => null);
    (async () => {
      try {
        const [rawInd, rawKind, rawLens, templates] = await Promise.all([
          read(INDICATORS_KEY),
          read(KIND_KEY),
          read(LENS_KEY),
          loadTemplates(),
        ]);
        if (!alive) return;
        const touched = prefsTouchedRef.current;
        if (rawInd && !touched.has(INDICATORS_KEY)) {
          let saved: unknown = null;
          try {
            saved = JSON.parse(rawInd);
          } catch {
            /* تالف ⇒ القالب */
          }
          // المحفوظ (ولو فارغاً — أطفأها المتداول كلّها) يتقدّم على قالب بُلّغ قبل القراءة
          if (Array.isArray(saved) && saved.every((x) => typeof x === 'string' && x !== '')) {
            setIndicators(saved as IndicatorId[]);
          }
        }
        // لا محفوظ ⇒ القالب الافتراضي (الأوّل) كما يطبّقه الشارت حين لا تمرّر الأمّ شيئاً؛ لا يُكتب — ليس اختيار المتداول هنا
        const tpl = templates[0];
        const kindRaw = rawKind ?? tpl?.kind ?? null;
        if (!touched.has(KIND_KEY) && CHART_KINDS.some((k) => k.id === kindRaw)) setKind(kindRaw as ChartKind);
        const lensRaw = rawLens ?? tpl?.lens ?? null;
        if (!touched.has(LENS_KEY) && LENS_IDS.includes(lensRaw as MatrixLensId)) setLens(lensRaw as MatrixLensId);
      } finally {
        if (alive) indicatorsReadRef.current = true;
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  const [edgePanel, setEdgePanel] = useState<EdgePanelId>(null);
  const [dockTab, setDockTab] = useState<DockTabId>(null);
  const [quadOpen, setQuadOpen] = useState(false);
  // DESIGN-PRO §5.6 (chart-r65): مسك الشارت (تقاطع/سحب/رسم) ⇒ الشريط العلوي والحافّتان والرصيف 40%، بلا حركة (§6)؛
  // الرفع يعيدها. الشارت يُخفت أزراره بنفسه.
  const [chartTouch, setChartTouch] = useState(false);
  const chromeDim = chartTouch ? styles.chromeDim : null;
  const [showKinds, setShowKinds] = useState(false);
  /** DESIGN-PRO §4: اسم أداة الشريط العلوي يظهر بالمسك فقط ويختفي عند الرفع */
  const [topTipId, setTopTipId] = useState<string | null>(null);
  const [phoneWatchOpen, setPhoneWatchOpen] = useState(false);
  const [phoneWatchSymbols, setPhoneWatchSymbols] = useState<string[] | null>(null);
  const [layoutCount, setLayoutCount] = useState<FrameLayoutCount>(1);
  const [layoutShape, setLayoutShape] = useState<FrameLayoutShape>('square');
  // ما يُرسم فعلاً: الإطارات الأربعة (hero/f0..f2) بشبكة الهاتف والتخطيطات المتعدّدة، والشارت الرئيسي (chart) بشارت واحد
  // والظلّ على الشاشة العريضة. الاستطلاع ووسم «متّصل» يتبعانه — خانة مخفية لا تجلب، ونتيجتها القديمة لا تقرّر الوسم.
  const framesShown = phone || (layoutShape !== 'shadow' && layoutCount > 1);
  const slotResults = Object.entries(slotOk)
    .filter(([k]) => (k === 'chart') !== framesShown)
    .map(([, ok]) => ok);
  const online: boolean | null = slotResults.length === 0 ? null : slotResults.some(Boolean);
  const [timeSyncEnabled, setTimeSyncEnabled] = useState(false);
  const [syncLeaderId, setSyncLeaderId] = useState<string>('DXY');
  const [syncWindow, setSyncWindow] = useState<SyncTimeWindow | null>(null);
  const [frameOrder, setFrameOrder] = useState<string[]>(['DXY', 'pair-0', 'pair-1', 'pair-2']);
  const [panSpeed, setPanSpeed] = useState<PanSpeedPercent>(DEFAULT_PAN_SPEED);
  const [shadowSlots, setShadowSlots] = useState<ShadowSlots>([...DEFAULT_SHADOW_SLOTS]);
  const [shadowEnabled, setShadowEnabled] = useState<ShadowEnabled>([
    ...DEFAULT_SHADOW_ENABLED,
  ]);
  const [shadowSeries, setShadowSeries] = useState<ChartSeries[]>([]);
  const shadowSeriesRef = useRef<ChartSeries[]>([]);
  shadowSeriesRef.current = shadowSeries;
  const shadowLoadGen = useRef(0);
  // متى جُلبت كل خانة ظلّ ولأيّ (رمز، فريم) وكم شمعة — تبديل خانة واحدة أو فريمها، أو وصول شموع الشارت الأساسي، يعيد
  // تشغيل التأثير أدناه: كان يجلب الخانات الثلاث من جديد (3 طلبات من حدّ المزوّد) بينما اثنتان جُلبتا قبل ثوانٍ.
  const shadowFetchedRef = useRef<({ key: string; need: number; at: number } | null)[]>([null, null, null]);
  // حارس سباق شبكة إضافي (نفس فئة `loadChart::isStale` أدناه): ضغطتان متتاليتان سريعتان على نفس
  // عنصر تحكم إطار/رمز رئيسي أثناء رحلة شبكة واحدة قد تُطبِّقان النتيجتين بترتيب معكوس — عدّاد
  // توليد لكل هدف كتابة (نفس نمط `shadowLoadGen` أعلاه) يضمن تطبيق الرد الأحدث فقط. **لا يغطّي**
  // تعارضاً مع تحديث `loadTerminal` الدوري الكامل (نطاق أوسع، فئة خطر مختلفة، خارج هذا الإصلاح عمداً
  // — راجع HANDOFF.md).
  const frameLoadGen = useRef<[number, number, number]>([0, 0, 0]);
  const dxyLoadGen = useRef(0);
  const [focus, setFocus] = useState<{
    symbol: string;
    tf: Timeframe;
    tool?: DrawTool;
    kind?: ChartKind;
    indicators?: IndicatorId[];
  } | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeWatchlist(setPhoneWatchSymbols);
    void ensureWatchlistLoaded().catch(() => undefined);
    return unsubscribe;
  }, []);

  const watchSymbols = useMemo(
    () => ['DXY', ...frameSymbols, ...WATCHLIST.map((w) => w.symbol)],
    [frameSymbols]
  );
  /**
   * تركيز الشاشة — شاشات التبويبات السفلية **تبقى مُركَّبة** بعد الانتقال عنها، فما تحمله من
   * مؤقّتات يعمل بقيّة الجلسة خلف الشاشة. يُقرأ بـ`addListener('focus'/'blur')` كما بشاشة الأدوات
   * حرفياً. القيمة الابتدائية `true`: الشاشة تُركَّب وهي المعروضة، وحدث `focus` قد يكون مضى قبل
   * تسجيل المستمع.
   *
   * يُمرَّر لقائمة المتابعة (دورة قراءة `/api/alerts`) **ولمقبس التيكات** (`useMultiLiveTicks` أدناه): كان يبقى مفتوحاً
   * خلف الشاشة بقيّة الجلسة (بطارية وبيانات وإعادة رسمٍ لشاشة مخفيّة مع كل تيك). بالعودة يُعاد الاتصال؛ التيكات السابقة
   * تبقى معروضة بعمرها (`source.as_of`) حتى أول رسالة. صفّ التنسيق «tools ⇐ chart» (09-23) — موضع الاستدعاء هنا بملفّي.
   */
  const navigation = useNavigation();
  const [screenFocused, setScreenFocused] = useState(true);
  useEffect(() => {
    const nav = navigation as unknown as {
      addListener: (e: 'focus' | 'blur', cb: () => void) => () => void;
      isFocused?: () => boolean;
    };
    if (typeof nav.isFocused === 'function') setScreenFocused(nav.isFocused());
    const offFocus = nav.addListener('focus', () => setScreenFocused(true));
    const offBlur = nav.addListener('blur', () => setScreenFocused(false));
    return () => {
      offFocus();
      offBlur();
    };
  }, [navigation]);
  const liveTicks = useMultiLiveTicks(watchSymbols, screenFocused);

  const openFocus = (
    sym: string,
    timeframe: Timeframe = tf,
    opts?: { tool?: DrawTool; kind?: ChartKind; indicators?: IndicatorId[] }
  ) => {
    setSymbol(sym);
    setTf(timeframe);
    setFocus({
      symbol: sym,
      tf: timeframe,
      tool: opts?.tool,
      kind: opts?.kind ?? kind,
      indicators: opts?.indicators ?? (indicators.length ? indicators : undefined),
    });
  };

  useEffect(() => {
    (async () => {
      // كل مفتاح وحده: كانت القراءات بـ`try` واحد، فقيمةٌ تالفة واحدة (JSON مقطوع لترتيب الإطارات) تُسقط كل ما بعدها
      // — إطار الدولار، رمز البطل، خانات الظلّ، سرعة السحب — بصمت عند كل إقلاع
      const get = async (key: string): Promise<string | null> => {
        if (prefsTouchedRef.current.has(key)) return null;
        try {
          const raw = await AsyncStorage.getItem(key);
          // ومرّة ثانية بعد القراءة (كسرعة السحب أدناه): نقرةٌ أثناء انتظارها — والقراءة الأولى أبطؤها ببدء بارد — كانت تُدهَس
          // بالمحفوظ على الشاشة بينما التخزين يحمل ما نُقر
          return prefsTouchedRef.current.has(key) ? null : raw;
        } catch {
          return null;
        }
      };
      const json = (raw: string | null): unknown => {
        if (!raw) return null;
        try {
          return JSON.parse(raw) as unknown;
        } catch {
          return null;
        }
      };
      try {
        const parsedTfs = json(await get(PREFS_KEY));
        if (Array.isArray(parsedTfs) && parsedTfs.length === 3 && parsedTfs.every(isTimeframe)) {
          const saved = parsedTfs as Timeframe[];
          const edits = slotEditsRef.current.get(PREFS_KEY);
          setFrameTfs(saved.map((v, i) => (edits?.get(i) as Timeframe | undefined) ?? v));
          flushSlots(PREFS_KEY, saved);
        }
        const syms = json(await get(SYMBOLS_KEY));
        // رموز نصّية غير فارغة فقط: `[null, …]` كان يُمرَّر إلى `api.chart` كما هو
        if (Array.isArray(syms) && syms.length === 3 && syms.every((x) => typeof x === 'string' && x.trim() !== '')) {
          const saved: [string, string, string] = [syms[0], syms[1], syms[2]];
          const edits = slotEditsRef.current.get(SYMBOLS_KEY);
          setFrameSymbols([edits?.get(0) ?? saved[0], edits?.get(1) ?? saved[1], edits?.get(2) ?? saved[2]]);
          flushSlots(SYMBOLS_KEY, saved);
        }
        const parsedLayout = Number(await get(LAYOUT_COUNT_KEY));
        if ([1, 2, 3, 4].includes(parsedLayout)) {
          setLayoutCount(parsedLayout as FrameLayoutCount);
        }
        const shapeRaw = await get(LAYOUT_SHAPE_KEY);
        if (shapeRaw === 'square' || shapeRaw === 'rect' || shapeRaw === 'shadow') {
          setLayoutShape(shapeRaw);
          if (shapeRaw === 'shadow') setLayoutCount(1);
        }
        const syncRaw = await get(TIME_SYNC_KEY);
        if (syncRaw === '1' || syncRaw === 'true') {
          setTimeSyncEnabled(true);
        }
        const order = json(await get('matrix.home.frames.order.v1'));
        if (Array.isArray(order) && order.every((x) => typeof x === 'string')) {
          setFrameOrder(order as string[]);
        }
        const dxyTfRaw = await get(DXY_TF_KEY);
        if (dxyTfRaw && isTimeframe(dxyTfRaw)) {
          setDxyTf(dxyTfRaw);
        }
        const heroRaw = await get(DXY_SYMBOL_KEY);
        if (heroRaw && heroRaw.trim()) {
          setHeroSymbol(heroRaw.toUpperCase());
        }
        const shadow = json(await get(SHADOW_SECONDARY_KEY));
        if (Array.isArray(shadow) && shadow.length >= 3 && shadow.every(isTimeframe)) {
          setShadowSlots([shadow[0], shadow[1], shadow[2]]);
        }
        const enabled = json(await get(SHADOW_ENABLED_KEY));
        if (Array.isArray(enabled) && enabled.length >= 3 && enabled.every((x) => typeof x === 'boolean')) {
          setShadowEnabled([Boolean(enabled[0]), Boolean(enabled[1]), Boolean(enabled[2])]);
        }
        if (!prefsTouchedRef.current.has(PAN_SPEED_TOUCH)) {
          const speed = await loadPanSpeed();
          if (!prefsTouchedRef.current.has(PAN_SPEED_TOUCH)) setPanSpeed(clampPanSpeed(speed));
        }
      } catch {
        /* defaults */
      } finally {
        // لا محفوظ صالح (أو فشلت القراءة) ⇒ الخانات المنقورة فوق الافتراضي، كما كانت تُكتب
        flushSlots(PREFS_KEY, [...DEFAULT_FRAME_TIMEFRAMES]);
        flushSlots(SYMBOLS_KEY, [...DEFAULT_LAYOUT.frameSymbols]);
        setPrefsReady(true);
      }
    })();
  }, []);

  // القائمة قُرئت: الخانات المنقورة قبلها فوق المحفوظ تُكتب مرّةً واحدة؛ بعدها تكتب النقرات القائمة كاملة كما كانت
  function flushSlots(key: string, saved: string[]) {
    if (!slotPending(key)) return;
    slotsReadRef.current.add(key);
    const edits = slotEditsRef.current.get(key);
    slotEditsRef.current.delete(key);
    if (!edits?.size) return;
    const merged = saved.map((v, i) => edits.get(i) ?? v);
    AsyncStorage.setItem(key, JSON.stringify(merged)).catch(() => {});
  }

  const persistTfs = useCallback(async (next: Timeframe[], slot: number) => {
    setFrameTfs(next);
    if (slotPending(PREFS_KEY)) {
      noteSlotEdit(PREFS_KEY, slot, next[slot]);
      return;
    }
    touchPref(PREFS_KEY);
    try {
      await AsyncStorage.setItem(PREFS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const persistDxyTf = useCallback(async (next: Timeframe) => {
    touchPref(DXY_TF_KEY);
    setDxyTf(next);
    try {
      await AsyncStorage.setItem(DXY_TF_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const persistFrameSymbols = useCallback(async (next: [string, string, string], slot: number) => {
    setFrameSymbols(next);
    if (slotPending(SYMBOLS_KEY)) {
      noteSlotEdit(SYMBOLS_KEY, slot, next[slot]);
      return;
    }
    touchPref(SYMBOLS_KEY);
    try {
      await AsyncStorage.setItem(SYMBOLS_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const changeFrameSymbol = useCallback(
    async (index: number, nextSym: string) => {
      if (frameSymbols[index] === nextSym) return;
      const next: [string, string, string] = [...frameSymbols];
      next[index] = nextSym;
      await persistFrameSymbols(next, index);
      pickSymbol(nextSym, frameTfs[index]);
      const gen = ++frameLoadGen.current[index];
      const hit = cachedSeries(nextSym, frameTfs[index]);
      if (hit) {
        setFrames((prev) => {
          const copy = [...prev];
          copy[index] = hit;
          return copy;
        });
      }
      try {
        const s = await fetchSeries(nextSym, frameTfs[index]);
        if (gen !== frameLoadGen.current[index]) return;
        setFrames((prev) => {
          const copy = [...prev];
          copy[index] = s;
          return copy;
        });
        markSlots({ [`f${index}`]: true });
      } catch {
        if (gen !== frameLoadGen.current[index]) return;
        setFrames((prev) => {
          const copy = [...prev];
          copy[index] = cachedSeries(nextSym, frameTfs[index]) ?? offlineFrame(nextSym, frameTfs[index]);
          return copy;
        });
        markSlots({ [`f${index}`]: false });
      }
    },
    [frameSymbols, frameTfs, persistFrameSymbols, markSlots]
  );

  const changeHeroSymbol = useCallback(
    async (nextSym: string) => {
      touchPref(DXY_SYMBOL_KEY);
      setHeroSymbol(nextSym);
      pickSymbol(nextSym, dxyTf);
      try {
        await AsyncStorage.setItem(DXY_SYMBOL_KEY, nextSym);
      } catch {
        /* ignore */
      }
      const gen = ++dxyLoadGen.current;
      const hit = cachedSeries(nextSym, dxyTf);
      if (hit) setDxy(hit);
      try {
        const s = await fetchSeries(nextSym, dxyTf);
        if (gen !== dxyLoadGen.current) return;
        setDxy(s);
        markSlots({ hero: true });
      } catch {
        if (gen !== dxyLoadGen.current) return;
        setDxy(cachedSeries(nextSym, dxyTf) ?? offlineFrame(nextSym, dxyTf));
        markSlots({ hero: false });
      }
    },
    [dxyTf, markSlots]
  );

  /** chart-r49: تخطيط محفوظ يعيد رمز الشارت الرئيسي وفريمه معاً (التخزين كتبه تبويب الأدوات قبل الانتقال). */
  const applyHeroLayout = useCallback(async (nextSym: string, nextTf: Timeframe) => {
    touchPref(DXY_SYMBOL_KEY, DXY_TF_KEY);
    setHeroSymbol(nextSym);
    setDxyTf(nextTf);
    pickSymbol(nextSym, nextTf);
    try {
      await AsyncStorage.setItem(DXY_SYMBOL_KEY, nextSym);
      await AsyncStorage.setItem(DXY_TF_KEY, nextTf);
    } catch {
      /* ignore */
    }
    const gen = ++dxyLoadGen.current;
    const hit = cachedSeries(nextSym, nextTf);
    if (hit) setDxy(hit);
    try {
      const s = await fetchSeries(nextSym, nextTf);
      if (gen !== dxyLoadGen.current) return;
      setDxy(s);
      markSlots({ hero: true });
    } catch {
      if (gen !== dxyLoadGen.current) return;
      setDxy(cachedSeries(nextSym, nextTf) ?? offlineFrame(nextSym, nextTf));
      markSlots({ hero: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const changeLayout = useCallback(
    async (next: FrameLayoutCount, shape: FrameLayoutShape) => {
      const count: FrameLayoutCount = shape === 'shadow' ? 1 : next;
      const nextShape: FrameLayoutShape =
        shape === 'shadow' ? 'shadow' : count === 1 ? 'square' : shape;
      touchPref(LAYOUT_COUNT_KEY, LAYOUT_SHAPE_KEY);
      if (nextShape === 'shadow' || count <= 1) touchPref(TIME_SYNC_KEY);
      setLayoutCount(count);
      setLayoutShape(nextShape);
      if (nextShape === 'shadow' || count <= 1) {
        setTimeSyncEnabled(false);
        setSyncWindow(null);
      }
      try {
        await AsyncStorage.setItem(LAYOUT_COUNT_KEY, String(count));
        await AsyncStorage.setItem(LAYOUT_SHAPE_KEY, nextShape);
        if (nextShape === 'shadow' || count <= 1) {
          await AsyncStorage.setItem(TIME_SYNC_KEY, '0');
        }
      } catch {
        /* keep in-memory choice */
      }
    },
    []
  );

  const [layoutMenuOpen, setLayoutMenuOpen] = useState(false);
  const pickLayout = useCallback(
    (count: FrameLayoutCount, shape: FrameLayoutShape) => {
      setLayoutMenuOpen(false);
      void changeLayout(count, shape);
    },
    [changeLayout]
  );
  /**
   * قرار ١٦ (Esc للإلغاء): القائمة كانت تُغلق باختيار تخطيط أو بالزرّ نفسه فقط — تبقى مفتوحة فوق الشارت بعد نقرة خارجها.
   * Esc يغلقها وحدها (التقاط، كـ`KeyboardShortcutsSheet`: لا يلغي رسماً جارياً تحتها)، والنقر خارجها يغلقها ويصل لهدفه كما هو.
   */
  const layoutMenuRef = useRef<ViewInstance>(null);
  useEffect(() => {
    if (Platform.OS !== 'web' || !layoutMenuOpen || typeof document === 'undefined') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      setLayoutMenuOpen(false);
    };
    const onDown = (event: PointerEvent) => {
      const node = layoutMenuRef.current as unknown as { contains?: (n: unknown) => boolean } | null;
      if (node?.contains?.(event.target)) return;
      setLayoutMenuOpen(false);
    };
    document.addEventListener('keydown', onKey, true);
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      document.removeEventListener('keydown', onKey, true);
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, [layoutMenuOpen]);
  const layoutA11y = (count: FrameLayoutCount, shape: FrameLayoutShape) =>
    shape === 'shadow'
      ? t.termShadowFrameA11y
      : `${shape === 'rect' ? t.termLayoutRectA11yPrefix : t.termLayoutSquareA11yPrefix} ${count}`;

  const multiCharts =
    !phone && layoutShape !== 'shadow' && layoutCount > 1;
  const timeSyncActive = timeSyncEnabled && multiCharts;

  const visibleFrameIds = useMemo(() => {
    const known = new Set(['DXY', 'pair-0', 'pair-1', 'pair-2']);
    const ordered = frameOrder.filter((id) => known.has(id));
    for (const id of ['DXY', 'pair-0', 'pair-1', 'pair-2']) {
      if (!ordered.includes(id)) ordered.push(id);
    }
    return ordered.slice(0, Math.max(1, layoutCount));
  }, [frameOrder, layoutCount]);

  // شريط الأخبار لكل ما يُرسم لا لـ`symbol` وحده: شبكة الهاتف (DXY/الخانة الرابعة + الأزواج الثلاثة) والتخطيطات المتعدّدة
  // (الإطارات الظاهرة بترتيبها). `symbol` ابتدائياً EURUSD لا يُستعاد ولا يُرسم هناك — كان الشريط يسكت عن قرار بنك إنجلترا
  // وإطار GBPUSD على الشاشة (ويحذّر من خبر يورو لا إطار له). بشارت واحد (والظلّ) ⇒ `symbol` وحده كما كان.
  const bannerFrameSymbols = useMemo(() => {
    if (!framesShown || focus) return undefined;
    const ids = phone ? ['DXY', 'pair-0', 'pair-1', 'pair-2'] : visibleFrameIds;
    return ids.map((id) => (id === 'DXY' ? heroSymbol : frameSymbols[Number(id.slice(5))])).filter(Boolean);
  }, [framesShown, focus, phone, visibleFrameIds, heroSymbol, frameSymbols]);

  useEffect(() => {
    if (!timeSyncActive) return;
    if (!visibleFrameIds.includes(syncLeaderId)) {
      setSyncLeaderId(visibleFrameIds[0] ?? 'DXY');
    }
  }, [timeSyncActive, visibleFrameIds, syncLeaderId]);

  const toggleTimeSync = useCallback(async () => {
    if (!multiCharts) return;
    touchPref(TIME_SYNC_KEY);
    setTimeSyncEnabled((prev) => {
      const next = !prev;
      if (!next) {
        setSyncWindow(null);
      } else {
        const leader = visibleFrameIds[0] ?? 'DXY';
        setSyncLeaderId(leader);
        setSyncWindow(null);
      }
      void AsyncStorage.setItem(TIME_SYNC_KEY, next ? '1' : '0');
      return next;
    });
  }, [multiCharts, visibleFrameIds]);

  const stripSyncPrice = useCallback((win: SyncTimeWindow): SyncTimeWindow => {
    const next: SyncTimeWindow = {
      start: win.start,
      end: win.end,
      xPanNorm: win.xPanNorm ?? 0,
    };
    return next;
  }, []);

  const timeSyncActiveRef = useRef(timeSyncActive);
  timeSyncActiveRef.current = timeSyncActive;

  const handleSyncFromFrame = useCallback(
    (frameId: string, win: SyncTimeWindow) => {
      if (!timeSyncActiveRef.current) return;
      setSyncLeaderId(frameId);
      setSyncWindow(stripSyncPrice(win));
    },
    [stripSyncPrice]
  );

  /** callbacks ثابتة الهوية — تجنّب حلقة: نشر → render → دالة جديدة → تصفير مفتاح → إعادة نشر */
  const syncPublishByFrame = useMemo(() => {
    const ids = ['DXY', 'pair-0', 'pair-1', 'pair-2'] as const;
    const map: Record<string, (win: SyncTimeWindow) => void> = {};
    for (const id of ids) {
      map[id] = (win) => handleSyncFromFrame(id, win);
    }
    return map;
  }, [handleSyncFromFrame]);

  const syncActivateByFrame = useMemo(() => {
    const ids = ['DXY', 'pair-0', 'pair-1', 'pair-2'] as const;
    const map: Record<string, () => void> = {};
    for (const id of ids) {
      map[id] = () => setSyncLeaderId(id);
    }
    return map;
  }, []);

  const syncPropsFor = useCallback(
    (frameId: string) => {
      if (!timeSyncActive) {
        return {
          syncWindow: null as SyncTimeWindow | null,
          onSyncWindow: undefined as ((w: SyncTimeWindow) => void) | undefined,
          syncFollow: false,
          onSyncActivate: undefined as (() => void) | undefined,
          syncBadge: null as 'leader' | 'follow' | 'partial' | null,
        };
      }
      const isLeader = syncLeaderId === frameId;
      return {
        syncWindow,
        onSyncWindow: isLeader ? syncPublishByFrame[frameId] : undefined,
        syncFollow: !isLeader,
        onSyncActivate: syncActivateByFrame[frameId],
        syncBadge: (isLeader ? 'leader' : 'follow') as 'leader' | 'follow',
      };
    },
    [timeSyncActive, syncLeaderId, syncWindow, syncPublishByFrame, syncActivateByFrame]
  );

  const changePanSpeed = useCallback(async (next: PanSpeedPercent) => {
    const clamped = clampPanSpeed(next);
    touchPref(PAN_SPEED_TOUCH);
    setPanSpeed(clamped);
    await savePanSpeed(clamped);
  }, []);

  const persistShadowSlots = useCallback(async (next: ShadowSlots) => {
    touchPref(SHADOW_SECONDARY_KEY);
    setShadowSlots(next);
    try {
      await AsyncStorage.setItem(SHADOW_SECONDARY_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const persistShadowEnabled = useCallback(async (next: ShadowEnabled) => {
    touchPref(SHADOW_ENABLED_KEY);
    setShadowEnabled(next);
    try {
      await AsyncStorage.setItem(SHADOW_ENABLED_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, []);

  const setShadowSlot = useCallback(
    (index: 0 | 1 | 2, nextTf: Timeframe) => {
      if (nextTf === tf) return;
      const next: ShadowSlots = [...shadowSlots];
      next[index] = nextTf;
      void persistShadowSlots(next);
    },
    [tf, shadowSlots, persistShadowSlots]
  );

  const toggleShadowSlot = useCallback(
    (index: 0 | 1 | 2) => {
      const next: ShadowEnabled = [...shadowEnabled];
      next[index] = !next[index];
      void persistShadowEnabled(next);
    },
    [shadowEnabled, persistShadowEnabled]
  );

  const loadTerminal = useCallback(
    async () => {
      // نفس عدّادات الأجيال التي يستخدمها تبديل رمز فريم/الشارت الرئيسي: التحديث الدوري (كل 90 ثانية) كان
      // بلا حارس، فإن بدأ قبل تبديل EURUSD → USDJPY ووصل بعده أعاد شموع EURUSD للفريم تحت اسم USDJPY.
      // كل نتيجة تُكتب فقط إن لم يبدأ بعدها تحميل أحدث لنفس الخانة.
      const heroGen = ++dxyLoadGen.current;
      const frameGens = frameLoadGen.current.map((_, i) => ++frameLoadGen.current[i]);
      const apply = (hero: ChartSeries, frs: ChartSeries[]) => {
        if (heroGen === dxyLoadGen.current) setDxy(hero);
        setFrames((prev) => prev.map((old, i) => (frameGens[i] === frameLoadGen.current[i] ? frs[i] : old)));
      };
      // chart-r56: كل خانة مستقلّة — `Promise.all` كان يجعل فشل طلبٍ واحد «لا اتصال» للأربعة حتى الاستطلاع التالي (90 ث).
      const tfs = frameTfsRef.current;
      const slots: [string, Timeframe][] = [
        [heroSymbolRef.current, dxyTfRef.current],
        ...frameSymbolsRef.current.map((s, i): [string, Timeframe] => [s, tfs[i]]),
      ];
      const results = await Promise.allSettled(slots.map(([s, t]) => fetchSeries(s, t)));
      const got = results.map((r, i) =>
        r.status === 'fulfilled' ? r.value : cachedSeries(slots[i][0], slots[i][1]) ?? offlineFrame(slots[i][0], slots[i][1])
      );
      apply(got[0], got.slice(1));
      markSlots(
        Object.fromEntries(results.map((r, i) => [i === 0 ? 'hero' : `f${i - 1}`, r.status === 'fulfilled']))
      );
    },
    [markSlots]
  );

  const loadChart = useCallback(
    async (sym: string, timeframe: Timeframe, isStale?: () => boolean) => {
      const key = `${sym}|${timeframe}`;
      const stale = () => isStale?.() === true || chartKeyRef.current !== key;
      try {
        const s = await fetchSeries(sym, timeframe);
        if (stale()) return;
        setChart({ key, s });
        markSlots({ chart: true });
      } catch {
        if (stale()) return;
        setChart({ key, s: cachedSeries(sym, timeframe) ?? offlineFrame(sym, timeframe) });
        markSlots({ chart: false });
      }
    },
    [markSlots]
  );

  // الاستطلاعات الدورية الأربعة هنا (الإطارات، الشارت، Bid/Ask، الظلّ) تقف ما دامت الشاشة خلف تبويبٍ آخر (`screenFocused`):
  // الشاشة تبقى مُركَّبة، فكانت تجلب كل 90 ث بقيّة الجلسة لشارت لا يُرى — من حدّ المزوّد نفسه الذي إن نفد (429) أعاد
  // الخادم أسعاراً مخزّنة قديمة لحاسبة اللوت والتنبيهات. بالعودة يُعاد تشغيل كل تأثير فيجلب فوراً.
  // وتقف كذلك لما لا يُرسم: الإطارات الأربعة تُرسم بشبكة الهاتف وبالتخطيطات المتعدّدة فقط، والشارت الرئيسي بشارت
  // واحد والظلّ على الشاشة العريضة فقط — كان كلاهما يجلب كل 90 ث بلا عرض (1–4 طلبات من حدّ المزوّد نفسه).
  // ونافذتا التركيز والرباعي (`Modal` معتم بملء الشاشة يجلب رموزه بنفسه) تخفيان كل ما تحتهما — لا جلب خلفهما.
  useEffect(() => {
    if (!prefsReady || focus || quadOpen || !screenFocused || !framesShown) return;
    void loadTerminal();
    const id = setInterval(() => void loadTerminal(), 90_000);
    return () => clearInterval(id);
  }, [prefsReady, loadTerminal, focus, quadOpen, screenFocused, framesShown, framesReloadTick]);

  // حارس سباق شبكة: تجاهل ردّ متأخر لرمز/فريم زمني سابق (نفس نمط `alive` المستخدَم بلوحة الاقتباس
  // أدناه وبـ`FocusChartModal`/`QuadChartModal`) — تبديل سريع بين رموز المراقبة كان يترك آخر رد وصل
  // (لا آخر رمز مختار فعلياً) هو ما يُعرَض، بصرف النظر عن ترتيب وصول الشبكة الفعلي.
  const mainShown = !phone && (layoutShape === 'shadow' || layoutCount === 1) && !focus && !quadOpen;
  useEffect(() => {
    let alive = true;
    const hit = cachedSeries(symbol, tf);
    if (hit) setChart({ key: `${symbol}|${tf}`, s: hit });
    if (!screenFocused || !mainShown) return;
    void loadChart(symbol, tf, () => !alive);
    const id = setInterval(() => void loadChart(symbol, tf, () => !alive), 90_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [symbol, tf, loadChart, screenFocused, mainShown]);

  // سبريد Bid/Ask للرمز الحالي — بند 2 من قائمة الإطلاق (أولوية طارئة، docs/ROADMAP.md)
  // السطر يُعرض بشريط سطح المكتب لشارت واحد فقط (`desktopQuoteBar`) — على الهاتف وبالتخطيطات المتعدّدة والظلّ
  // وتحت نافذة التركيز كان الاستطلاع يجري كل 90 ث بلا عرض، يستهلك حدّ المزوّد نفسه الذي إن نفد (429) أعاد
  // الخادم أسعاراً مخزّنة قديمة لحاسبة اللوت وللتنبيهات.
  const showsSpread = screenFocused && !phone && layoutCount === 1 && layoutShape !== 'shadow' && !focus && !quadOpen;
  useEffect(() => {
    let alive = true;
    // لا نُبقي Bid/Ask الرمز السابق تحت اسم الرمز الجديد حتى يصل الرد
    setQuote(null);
    if (!showsSpread) return;
    const loadQuote = () => {
      api
        .marketQuote(symbol)
        .then((q) => {
          if (!alive) return;
          // Bid/Ask بجانب السعر الحيّ **حيٌّ أو لا شيء**: اقتباس بذري تجريبي (`isRealQuote`) أو إغلاق 15m مخزّن عند تعثّر المزوّد
          // (`as_of` أقدم من 3 د — حدّ «الدخول = السعر الحالي» بالحاسبة نفسه، `liveEntryQuoteState`) كان يُعرض كتسعيرة الآن.
          // السوق مغلق ⇒ آخر تسعيرة هي الصحيحة حتى الافتتاح.
          const now = Date.now();
          const live = isRealQuote(q) && liveEntryQuoteState(q, now, serverClockOffsetMs(serverNowSec(now), now)) !== 'stale';
          setQuote(live ? { bid: q.bid ?? null, ask: q.ask ?? null } : null);
        })
        .catch(() => {
          if (alive) setQuote(null);
        });
    };
    void loadQuote();
    const id = setInterval(loadQuote, 90_000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [symbol, showsSpread]);

  // الظلّ يُرسم فوق الشارت الرئيسي وحده: لا جلب تحت التركيز/الرباعي ولا بشبكة الهاتف (تخطيط «shadow» محفوظ من شاشة
  // عريضة) — كان يجلب الفريمات الثلاثة كل 90 ث (حتى 5000 شمعة لكلٍّ) لشارت لا يُرى، وكل رمز يُختار بنافذة التركيز ثلاثة أخرى
  useEffect(() => {
    if (!prefsReady || layoutShape !== 'shadow' || !screenFocused || phone || focus || quadOpen) {
      return;
    }
    const gen = ++shadowLoadGen.current;
    // QA1(a): كانت `mockSeries(...)` ثم `candles: []` ⇒ فارغة لكنها تحمل `last`/`change_pct` 2024. الآن بلا سعر إطلاقاً.
    const emptySlot = (secTf: Timeframe): ChartSeries => serverUnreachableSeries(symbol, secTf);

    const loadShadows = async () => {
      const primaryBars = Math.max(80, series?.candles?.length ?? 180);
      const prev = shadowSeriesRef.current;
      const results = await Promise.all(
        shadowSlots.map(async (secTf, i) => {
          if (secTf === tf) return emptySlot(secTf);
          const cached = prev[i];
          const cacheHit =
            cached &&
            cached.timeframe === secTf &&
            cached.symbol === symbol &&
            (cached.candles?.length ?? 0) > 0
              ? cached
              : null;

          // متوقف: لا نمسح الكاش — حتى يعود فوراً عند التشغيل
          if (!shadowEnabled[i]) {
            return cacheHit ?? emptySlot(secTf);
          }

          const need = shadowBarsNeeded(tf, secTf, primaryBars);
          const key = `${symbol}|${secTf}`;
          const last = shadowFetchedRef.current[i];
          if (cacheHit && last && last.key === key && last.need >= need && Date.now() - last.at < SHADOW_REUSE_MS) {
            return cacheHit;
          }
          try {
            const loaded = await api.chart(symbol, secTf, need);
            // ظلّ تجريبي/«غير متاح» بشموع ⇒ شموع مختلَقة فوق شارت حقيقي بلا شارة (الظلّ لا يحمل وسم مصدر) — يُسقَط كالفارغ
            if ((loaded.candles?.length ?? 0) > 0 && !isSyntheticProvenance(loaded.data_source)) {
              shadowFetchedRef.current[i] = { key, need, at: Date.now() };
              return loaded;
            }
            return cacheHit ?? emptySlot(secTf);
          } catch {
            // launch122: كانت `mockSeries` ⇒ ظلّ وهمي حول 1.0854 (2024) **فوق شارت حقيقي** حول 1.17. الفارغ يُسقَط من العرض.
            return cacheHit ?? emptySlot(secTf);
          }
        })
      );
      if (gen !== shadowLoadGen.current) return;
      setShadowSeries(results);
    };

    void loadShadows();
    const id = setInterval(() => void loadShadows(), 90_000);
    return () => {
      clearInterval(id);
    };
  }, [
    prefsReady,
    layoutShape,
    symbol,
    tf,
    shadowSlots,
    shadowEnabled,
    series?.candles?.length,
    screenFocused,
    phone,
    focus,
    quadOpen,
  ]);

  // عند مغادرة وضع الظل فقط نفرّغ الذاكرة
  useEffect(() => {
    if (layoutShape === 'shadow') return;
    shadowLoadGen.current += 1;
    shadowFetchedRef.current = [null, null, null];
    setShadowSeries([]);
  }, [layoutShape]);

  const onRefresh = async () => {
    setRefreshing(true);
    await Promise.all([framesShown ? loadTerminal() : null, mainShown ? loadChart(symbol, tf) : null]);
    setRefreshing(false);
  };

  const changeFrameTf = async (index: number, nextTf: Timeframe) => {
    if (frameTfs[index] === nextTf) return;
    const next = [...frameTfs] as Timeframe[];
    next[index] = nextTf;
    await persistTfs(next, index);
    const sym = frameSymbols[index];
    const hit = cachedSeries(sym, nextTf);
    // بلا كاش: تبقى الشموع القديمة بوسمها الحقيقي حتى يصل الجلب — وسمها بالفريم الجديد يُنهي تعتيم
    // ChartFrame فوراً ويدمج التيكات بشمعة من الفريم القديم.
    if (hit) {
      setFrames((prev) => {
        const copy = [...prev];
        copy[index] = hit;
        return copy;
      });
    }
    const gen = ++frameLoadGen.current[index];
    try {
      const s = await fetchSeries(sym, nextTf);
      if (gen !== frameLoadGen.current[index]) return;
      setFrames((prev) => {
        const copy = [...prev];
        copy[index] = s;
        return copy;
      });
      markSlots({ [`f${index}`]: true });
    } catch {
      if (gen !== frameLoadGen.current[index]) return;
      setFrames((prev) => {
        const copy = [...prev];
        copy[index] = cachedSeries(sym, nextTf) ?? offlineFrame(sym, nextTf);
        return copy;
      });
      markSlots({ [`f${index}`]: false });
    }
  };

  const changeDxyTf = async (nextTf: Timeframe) => {
    if (dxyTf === nextTf) return;
    await persistDxyTf(nextTf);
    const hit = cachedSeries(heroSymbol, nextTf);
    if (hit) setDxy(hit);
    const gen = ++dxyLoadGen.current;
    try {
      const s = await fetchSeries(heroSymbol, nextTf);
      if (gen !== dxyLoadGen.current) return;
      setDxy(s);
      markSlots({ hero: true });
    } catch {
      if (gen !== dxyLoadGen.current) return;
      setDxy(cachedSeries(heroSymbol, nextTf) ?? offlineFrame(heroSymbol, nextTf));
      markSlots({ hero: false });
    }
  };

  /** طلب فتح شارت من تبويب آخر (نتيجة الماسح): { openSymbol, openTf, nonce } — يُفتح شارت التركيز
   * ثم تُمسح المعاملات كي لا يُعاد فتحه عند العودة للشاشة. */
  const route = useRoute();


  const openReq = route.params as
    | { openSymbol?: string; openTf?: string; nonce?: number }
    | undefined;
  useEffect(() => {
    const sym = openReq?.openSymbol;
    if (!sym) return;
    const reqTf = openReq?.openTf && isTimeframe(openReq.openTf) ? openReq.openTf : tf;
    openFocus(sym, reqTf);
    navigation.setParams({ openSymbol: undefined, openTf: undefined, nonce: undefined } as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openReq?.nonce]);

  /** تطبيق تخطيط محفوظ من تبويب الأدوات: { layoutSymbols, layoutTfs, layoutNonce } — كان التخطيط يُكتب
   * للتخزين فقط والشاشة (مركّبة مسبقاً) لا تقرؤه إلا عند التركيب، فلا يتغيّر شيء حتى إعادة التشغيل. */
  const layoutReq = route.params as
    | {
        layoutSymbols?: string[];
        layoutTfs?: string[];
        /** chart-r49: الخانة الرابعة (الشارت الرئيسي) — فقط من تخطيط حفظها. */
        layoutHeroSymbol?: string;
        layoutHeroTf?: string;
        layoutNonce?: number;
      }
    | undefined;
  useEffect(() => {
    const syms = layoutReq?.layoutSymbols;
    const tfs = layoutReq?.layoutTfs;
    if (!layoutReq?.layoutNonce) return;
    if (Array.isArray(syms) && syms.length === 3 && syms.every((x) => typeof x === 'string' && x)) {
      touchPref(SYMBOLS_KEY);
      setFrameSymbols([syms[0], syms[1], syms[2]]);
    }
    if (Array.isArray(tfs) && tfs.length === 3 && tfs.every(isTimeframe)) {
      touchPref(PREFS_KEY);
      setFrameTfs([...tfs]);
    }
    setFramesReloadTick((n) => n + 1);
    const heroSym = layoutReq.layoutHeroSymbol;
    if (typeof heroSym === 'string' && heroSym.trim()) {
      const heroTf = layoutReq.layoutHeroTf;
      void applyHeroLayout(heroSym.trim().toUpperCase(), heroTf && isTimeframe(heroTf) ? heroTf : dxyTf);
    }
    navigation.setParams({
      layoutSymbols: undefined,
      layoutTfs: undefined,
      layoutHeroSymbol: undefined,
      layoutHeroTf: undefined,
      layoutNonce: undefined,
    } as never);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutReq?.layoutNonce]);

  const pickSymbol = (sym: string, timeframe?: Timeframe) => {
    setSymbol(sym);
    // phone: the pair strip above the chart switches the large chart itself
    if (phone && sym !== heroSymbol) void changeHeroSymbol(sym);
    if (timeframe) setTf(timeframe);
  };

  /**
   * تيك البثّ التجريبي (المزوّد متوقّف فيبثّ الـWebSocket أسعاراً عشوائية) فوق سلسلة حقيقية/مخزَّنة كان يُعرض سعراً
   * برأس الشاشة العريضة ويُمرَّر `lastPrice` — ونسبة اليوم تُحسب منه مقابل إغلاق أمس الحقيقي. شريط الهاتف ومرجع
   * التنبيه يستثنيانه أصلاً. يُقبل فقط حين السلسلة نفسها تجريبية (الإطار موسوم «تجريبي» فالحركة متّسقة معه).
   */
  const headTick = (() => {
    const tk = liveTicks[symbol];
    if (!tk) return null;
    // غير مؤكَّد (`unknown` من خادمٍ أقدم) يُقبل كذلك حين السلسلة نفسها غير مؤكَّدة (الرأس موسوم بمصدرها). **لا سلسلة
    // بعد** (رمز جديد يُحمَّل) ليست «سلسلة تجريبية»: `normalizeProvenance(undefined)` غير مؤكَّد فكان التيك العشوائي يُعرض
    // «السعر» بجانب شارت يُحمَّل ⇒ «—» حتى تصل السلسلة
    return isVerifiedTickKind(tk.source.kind) || (series != null && !isVerifiedTickKind(normalizeProvenance(series.data_source).kind))
      ? tk
      : null;
  })();
  const price = headTick?.price ?? series?.last ?? 0;

  /** تأكيد «مُسلَّح» بعد إنشاء تنبيه من الشارت — يختفي بعد 4 ثوانٍ. */
  const [armedMsg, setArmedMsg] = useState<string | null>(null);
  const armedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (armedTimerRef.current) clearTimeout(armedTimerRef.current);
    },
    []
  );
  /**
   * تنبيه بنقرتين من الشارت الرئيسي (زر التقاطع أو خط/منطقة مرسومة) — كان متاحاً بشارت التركيز وحده،
   * فمن الشاشة الرئيسية كان لا بدّ من فتح لوحة التنبيهات وكتابة السعر يدوياً. المنطق مشترك
   * (`chart/alertFromChart.ts`): الاتجاه من سعر مرجعي حقيقي للرمز نفسه، وبلا مرجع لا يُنشأ تنبيه.
   */
  /**
   * تنبيهات قيد الإنشاء (رمز + سعر) — متزامن: نقرٌ مزدوج على زرّ التنبيه بالشارت كان يُنشئ تنبيهين متطابقين (وإشعارين عند
   * بلوغ السعر). سعرٌ آخر أثناء الطلب يمرّ (تنبيهان مقصودان).
   */
  const alertsInFlightRef = useRef<Set<string>>(new Set());
  const alertFromChart = useCallback(
    async (alertPrice: number, origin?: ChartAlertOrigin) => {
      const key = `${symbol}\u0001${alertPrice}`;
      if (alertsInFlightRef.current.has(key)) return;
      alertsInFlightRef.current.add(key);
      try {
        const res = await createChartAlert({
          symbol,
          price: alertPrice,
          // تيكٌ متجمّد/تجريبي لا يقرّر «فوق/تحت» — آخر إغلاق حقيقي للسلسلة، أو اقتباس حيّ داخل createChartAlert
          refPrice: freshTickRefPrice(liveTicks[symbol]) ?? seriesRefPrice(series, symbol),
          note: origin === 'crosshair' ? t.focusAlertFromChartNote : t.focusAlertFromDrawingNote,
        });
        playSoftClick();
        setArmedMsg(`${t.alertsArmedPrefix}: ${armedText(symbol, res.condition, formatPrice(alertPrice, symbol))}`);
        if (armedTimerRef.current) clearTimeout(armedTimerRef.current);
        armedTimerRef.current = setTimeout(() => setArmedMsg(null), 4000);
      } catch {
        notify(t.focusAlertCreateFailedTitle, t.focusAlertCreateFailedBody);
      } finally {
        alertsInFlightRef.current.delete(key);
      }
    },
    [symbol, series, liveTicks, t]
  );
  const tickPrices = useMemo(() => {
    const out: Record<string, number> = {};
    for (const [sym, tick] of Object.entries(liveTicks)) {
      out[sym] = tick.price;
    }
    return out;
  }, [liveTicks]);
  // رموز تيكها ليس سعر مزوّد مؤكَّداً — البثّ التجريبي (fallback عشوائي) و`unknown` (خادمٌ أقدم بلا مصدر، ui4):
  // لا تلوين اتجاه ولا نسبة تغيّر ولا مسافة تنبيه، ويُوسم «تجريبي» بدل أن يبدو سعراً حيّاً.
  const demoTickSymbols = useMemo(
    () =>
      Object.entries(liveTicks)
        .filter(([, tick]) => !isVerifiedTickKind(tick.source.kind))
        .map(([sym]) => sym),
    [liveTicks]
  );
  const phoneStripSymbols = useMemo(
    () => phoneWatchSymbols ?? WATCHLIST.map((w) => w.symbol),
    [phoneWatchSymbols]
  );
  const stripDailyRefs = useDailyRefs(phone ? phoneStripSymbols : []);
  // رأس الشاشة العريضة: تغيّر اليوم كما بـ`ChartFrame`/قائمة المتابعة لا `series.change_pct` (من أول شمعة محمّلة).
  const headDailyRefs = useDailyRefs(phone ? [] : [symbol]);
  // إبقاء الزوج النشط ظاهراً بشريط الهاتف حين يتبدّل من مكان آخر (عجلة الأزواج/البحث/التنبيه).
  const phoneStripRef = useRef<ScrollViewInstance | null>(null);
  // A chart being dragged stops the page from scrolling at once (otherwise on iPhone the page takes the finger
  // after a few pixels and the candles never move). `chartTouch` above only turns on after a delay.
  const [pageScrollLocked, setPageScrollLocked] = useState(false);
  const lockPageScroll = useCallback((locked: boolean) => setPageScrollLocked(locked), []);
  const phoneStripX = useRef<Record<string, number>>({});
  useEffect(() => {
    if (!phone) return;
    const x = phoneStripX.current[symbol];
    if (x == null) return;
    phoneStripRef.current?.scrollTo({ x: Math.max(0, x - 48), animated: true });
  }, [phone, symbol]);
  /**
   * ui16b/backend-r19: رمز لا يقدّمه المزوّد (DXY) يصل بسلسلة بذرة حول 104.25 — كان الشارت الرئيسي يرسمها وسعرها برأس
   * الشاشة العريضة كأنها سوق. الآن الإشعار مكان الشارت، والسعر والسبريد «—» كـ`ChartFrame`/`FocusChartModal`.
   * و`series` null = الجلب لم يصل بعد (chart-r47 c): مؤشّر تحميل لا شموع بذرة، ولا وسم مصدر لها.
   */
  const heroNoRealData = series != null && seriesHasNoRealData(series.data_source);
  // chart-r88a: التبديل لرمز/فريم غير مخزَّن يجعل `series` null — كان مؤشّر التحميل يحلّ محلّ `MatrixChart` فيُهدم ويضيع
  // التكبير والتراجع وإخفاء الرسوم. الآن آخر سلسلة معروضة تبقى مركَّبة باهتةً بلا لمس تحت المؤشّر (كـ`FocusChartModal`)،
  // والمؤشّر الكامل بأوّل تحميل فقط. بعد إشعار «غير متاح» الشارت مفكوك أصلاً ⇒ لا سلسلة قديمة تُعرض.
  const lastShownSeriesRef = useRef<ChartSeries | null>(null);
  if (series) lastShownSeriesRef.current = heroNoRealData ? null : series;
  const shownSeries = series ?? lastShownSeriesRef.current;
  const chartStale = series == null && shownSeries != null;
  // chart-r47: الدوّار وحده لا يقول ماذا يُحمَّل — النصّ ظاهر وهو نفسه الـlabel.
  // launch120: `{tf}` باسمه المترجَم («15 د»/«يومي») لا المعرّف الخام «D»، والـlabel بصيغته المنطوقة («15 دقيقة»).
  const firstLoadText = t.chartFirstLoad.replace('{symbol}', symbol).replace('{tf}', t.tfLabels[tf]);
  const firstLoadA11y = t.chartFirstLoad.replace('{symbol}', symbol).replace('{tf}', t.tfLabelsA11y[tf]);
  const heroTick = liveTicks[symbol] ?? null;
  const heroNowMs = useTickFreshnessClock(heroTick?.source.as_of ?? null);
  const heroNowSec = heroNowMs / 1000;
  const dsKindLabels = {
    provider: t.dsKindProvider,
    demo: t.dsKindDemo,
    cache: t.dsKindCache,
    unknown: t.dsKindUnknown,
    unavailable: t.dsKindUnavailable,
  };
  const dsTickLabels = { live: t.dsTickLive, demoTick: t.dsTickDemo, lastPrice: t.dsLastPriceWord };
  const heroStatusBits = [
    online === null ? null : online ? t.termServerOnline : t.termServerOffline,
    // backend-r1/ui16b: DXY لا يقدّمه المزوّد أصلاً — «تجريبي» العامة توحي بعطلٍ مؤقت. الشارت نفسه صار الإشعار
    // (`chartNotOfferedTitle/Body`)، فالوسم القصير يكفي؛ و`originUnavailableProvider` («الرسم مولَّد للعرض») لم تعد صادقة.
    // ولا وسم تيك: «تيك تجريبي» بجانب «غير متاح» يوحي بسعرٍ ما.
    !series
      ? null
      : heroNoRealData
        ? t.dsKindUnavailable
        : provenanceLabel(normalizeProvenance(series.data_source), dsKindLabels),
    heroTick && !heroNoRealData
      ? tickStatusLabel(heroTick.source, heroTick.source.as_of, heroNowSec, dsTickLabels) ??
        t.termLastPriceWord
      : null,
    marketStatusLabel(symbol, { open: t.dsMarketOpen, closed: t.dsMarketClosed }),
  ].filter(Boolean);

  const topActions = [
    {
      id: 'ind',
      mark: '∑',
      tip: t.termIndicatorsWord,
      run: () => setEdgePanel(edgePanel === 'indicators' ? null : 'indicators'),
    },
    {
      id: 'al',
      mark: '⚑',
      tip: t.termAlertWord,
      run: () => setEdgePanel(edgePanel === 'alerts' ? null : 'alerts'),
    },
    { id: 'rp', mark: '↺', tip: t.refreshBtn, run: () => void onRefresh() },
    ...(phone
      ? [
          {
            id: 'spd',
            mark: 'cruise',
            // كان الرقم وحده ⇒ قارئ الشاشة «أداة: 50» والتلميح «50» بلا اسم
            tip: `${t.panChartSpeedPrefix} ${panSpeed}`,
            run: () => {
              const stepped = clampPanSpeed(panSpeed >= 100 ? 10 : panSpeed + 10);
              void changePanSpeed(stepped);
            },
          },
        ]
      : []),
    // DESIGN-PRO §5.1 (ui45): على الحاسوب المختار الكامل بالشريط العلوي هو مكان الإطارات الوحيد — «▦» للهاتف وحده
    ...(phone ? [{ id: 'q2', mark: '▦', tip: t.railOpenQuadA11y, run: () => setQuadOpen(true) }] : []),
    { id: 'set', mark: '⚙', tip: t.termKindWord, run: () => setShowKinds((v) => !v) },
  ];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <StatusBar barStyle="light-content" />

      <View style={[styles.topBar, phone && styles.topBarPhone, chromeDim]}>
        <SymbolPairMenu
          value={symbol}
          onPick={pickSymbol}
          onLongPress={() => openFocus(symbol, tf)}
        />

        {!phone && layoutCount === 1 && layoutShape !== 'shadow' ? (
          <View style={styles.tfScroll}>
            <TimeframeBar value={tf} onChange={setTf} arabic={rtl} />
          </View>
        ) : null}

        {!phone ? (
          // Anas W2 / DESIGN-PRO §7: كانت تسعة أزرار (مربّع 1–4، مستطيل 2–4، الظل) للوظيفة نفسها ⇒ زرّ واحد يعرض التخطيط الحالي وقائمة منسدلة.
          <View ref={layoutMenuRef} style={styles.layoutMenuWrap}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: layoutMenuOpen }}
              style={({ pressed }) => [
                styles.layoutMenuTrigger,
                layoutMenuOpen && styles.layoutSwitchBtnOn,
                pressed && {
                  opacity: buttons.pressedOpacity,
                  transform: [{ scale: buttons.pressedScale }],
                },
              ]}
              onPress={() => setLayoutMenuOpen((v) => !v)}
              accessibilityLabel={layoutA11y(layoutCount, layoutShape)}
              hitSlop={4}
            >
              {layoutShape === 'shadow' ? (
                <Text style={styles.layoutSwitchNum}>{t.termShadowWord}</Text>
              ) : (
                <>
                  <LayoutGlyph count={layoutCount} shape={layoutShape} active={false} />
                  <Text style={styles.layoutSwitchNum}>{layoutCount}</Text>
                </>
              )}
              <Text style={styles.layoutMenuCaret}>{layoutMenuOpen ? '▴' : '▾'}</Text>
            </Pressable>
            {layoutMenuOpen ? (
              <View style={styles.layoutMenuPanel}>
                {(
                  [
                    ['square', [1, 2, 3, 4], t.termSquareWord],
                    ['rect', [2, 3, 4], t.termRectWord],
                  ] as [FrameLayoutShape, FrameLayoutCount[], string][]
                ).map(([shape, counts, word]) => (
                  <View key={shape} style={styles.layoutMenuRow}>
                    <Text style={styles.layoutMenuRowTag}>{word}</Text>
                    {counts.map((count) => {
                      const active = layoutCount === count && layoutShape === shape;
                      return (
                        <Pressable
                          accessibilityRole="button"
                          key={`${shape}-${count}`}
                          style={({ pressed }) => [
                            styles.layoutSwitchBtn,
                            active && styles.layoutSwitchBtnOn,
                            pressed && {
                              opacity: buttons.pressedOpacity,
                              transform: [{ scale: buttons.pressedScale }],
                            },
                          ]}
                          onPress={() => pickLayout(count, shape)}
                          accessibilityLabel={layoutA11y(count, shape)}
                          accessibilityState={{ selected: active }}
                        >
                          <LayoutGlyph count={count} shape={shape} active={active} />
                          <Text style={[styles.layoutSwitchNum, active && styles.layoutSwitchNumOn]}>
                            {count}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ))}
                <Pressable
                  accessibilityRole="button"
                  style={({ pressed }) => [
                    styles.layoutMenuShadow,
                    layoutShape === 'shadow' && styles.layoutSwitchBtnOn,
                    pressed && {
                      opacity: buttons.pressedOpacity,
                      transform: [{ scale: buttons.pressedScale }],
                    },
                  ]}
                  onPress={() => pickLayout(1, 'shadow')}
                  accessibilityLabel={t.termShadowFrameA11y}
                  accessibilityState={{ selected: layoutShape === 'shadow' }}
                >
                  <Text
                    style={[
                      styles.layoutSwitchNum,
                      layoutShape === 'shadow' && styles.layoutSwitchNumOn,
                    ]}
                  >
                    {t.termShadowFrameA11y}
                  </Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ) : null}

        {!phone && multiCharts ? (
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.timeSyncBtn,
              timeSyncActive && styles.timeSyncBtnOn,
              pressed && {
                opacity: buttons.pressedOpacity,
                transform: [{ scale: buttons.pressedScale }],
              },
            ]}
            onPress={() => void toggleTimeSync()}
            accessibilityLabel={t.termTimeSyncLabel}
            accessibilityState={{ checked: timeSyncActive }}
          >
            <Text style={[styles.timeSyncText, timeSyncActive && styles.timeSyncTextOn]}>
              {t.termTimeSyncLabel}
            </Text>
          </Pressable>
        ) : null}
        {!phone && layoutShape === 'shadow' ? (
          <Text style={styles.timeSyncHint}>{t.termTimeSyncUnavailable}</Text>
        ) : null}

        {!phone ? (
          <View style={styles.panSpeedSlot}>
            <PanSpeedSlider value={panSpeed} onChange={(v) => void changePanSpeed(v)} />
          </View>
        ) : null}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.topDock}
          style={styles.topDockScroll}
        >
          {topActions.map((a) => (
            <Pressable
              accessibilityRole="button"
              key={a.id}
              style={({ pressed }) => [
                styles.topBtn,
                pressed && {
                  opacity: buttons.pressedOpacity,
                  transform: [{ scale: buttons.pressedScale }],
                },
              ]}
              onPress={a.run}
              onLongPress={() => setTopTipId(a.id)}
              onPressOut={() => setTopTipId(null)}
              delayLongPress={400}
              accessibilityLabel={`${t.termToolA11yPrefix}: ${a.tip}`}
            >
              {a.mark === 'cruise' ? (
                // DESIGN-PRO §4: زرّ فعلٍ لا اختيار ⇒ بلا لون التأكيد وقت السكون (كان تأكيداً ثانياً بالشريط)
                <CruiseSpeedMark size={14} />
              ) : (
                <Text style={styles.topMark}>{a.mark}</Text>
              )}
              {topTipId === a.id ? (
                <Text style={styles.topTip} numberOfLines={1}>
                  {a.tip}
                </Text>
              ) : null}
            </Pressable>
          ))}
        </ScrollView>
      </View>

      {showKinds ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.kindRow}
        >
          {localizedChartKinds(t).map((k) => (
            <Pressable
              accessibilityRole="button"
              key={k.id}
              style={({ pressed }) => [
                styles.kindChip,
                kind === k.id && styles.kindChipOn,
                pressed && {
                  opacity: buttons.pressedOpacity,
                  transform: [{ scale: buttons.pressedScale }],
                },
              ]}
              onPress={() => {
                pickKind(k.id);
                setShowKinds(false);
              }}
              accessibilityLabel={`${t.termChartKindA11yPrefix}: ${k.label}`}
              accessibilityState={{ selected: kind === k.id }}
            >
              <Text style={[styles.kindText, kind === k.id && styles.kindTextOn]}>{k.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}

      {phone ? (
        <ScrollView
          ref={phoneStripRef}
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.phoneWatchRow}
          style={styles.phoneWatch}
        >
          {phoneStripSymbols.map((sym) => {
            // تغيّر اليوم بنظرة: فقط مع تيك مزوّد مؤكَّد (لا البثّ التجريبي ولا `unknown`) ومرجع إغلاق أمس.
            const tick = liveTicks[sym];
            const chg =
              tick && isVerifiedTickKind(tick.source.kind) ? dailyChange(tick.price, stripDailyRefs[sym], sym) : null;
            const pctText = chg ? formatPct(chg.pct) : null;
            return (
              <Pressable
                accessibilityRole="button"
                key={sym}
                style={({ pressed }) => [
                  styles.pill,
                  styles.pillRow,
                  symbol === sym && styles.pillOn,
                  pressed && {
                    opacity: buttons.pressedOpacity,
                    transform: [{ scale: buttons.pressedScale }],
                  },
                ]}
                onPress={() => pickSymbol(sym)}
                onLayout={(e) => {
                  phoneStripX.current[sym] = e.nativeEvent.layout.x;
                }}
                accessibilityLabel={`${t.termSymbolA11yPrefix}: ${sym}${pctText ? ` ${pctText}` : ''}`}
                accessibilityState={{ selected: symbol === sym }}
              >
                <Text style={[styles.pillText, symbol === sym && styles.pillTextOn]}>
                  {sym}
                </Text>
                {chg && pctText ? (
                  <Text
                    style={[
                      styles.pillChg,
                      chg.dir === 'up' && styles.pillChgUp,
                      chg.dir === 'down' && styles.pillChgDown,
                    ]}
                  >
                    {ltr(`${chg.dir === 'up' ? '▲' : chg.dir === 'down' ? '▼' : ''}${pctText}`)}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            style={({ pressed }) => [
              styles.pill,
              pressed && {
                opacity: buttons.pressedOpacity,
                transform: [{ scale: buttons.pressedScale }],
              },
            ]}
            onPress={() => setPhoneWatchOpen(true)}
            accessibilityLabel={t.termManageWatchlistLabel}
          >
            <Text style={styles.pillText}>{t.termManageWord}</Text>
          </Pressable>
        </ScrollView>
      ) : null}

      <NewsRiskBanner chart symbol={bannerFrameSymbols?.[0] ?? symbol} alsoSymbols={bannerFrameSymbols?.slice(1)} />

      <View style={styles.workspace}>
        {!phone ? (
          <View style={[styles.railDimWrap, chromeDim]}>
            <LeftDrawRail
              activeLens={lens}
              activeTool={tool}
              onLens={pickLens}
              onTool={(nextTool) => {
                setTool(nextTool);
              }}
              onQuad={() => setQuadOpen(true)}
            />
          </View>
        ) : null}

        {!phone && layoutShape === 'shadow' ? (
          <View style={styles.desktopMain}>
            <View style={styles.desktopQuoteBar}>
              <View style={styles.desktopQuoteIdentity}>
                <View>
                  <SymbolPairMenu
                    large
                    value={symbol}
                    onPick={pickSymbol}
                    onLongPress={() => openFocus(symbol, tf)}
                  />
                  <Text style={styles.desktopMarket}>
                    {t.termShadowFrameA11y} · {t.termPrimaryWord} {t.tfLabels[tf]}
                  </Text>
                </View>
              </View>
              <View style={styles.shadowHintBox}>
                <Text style={[styles.shadowHintText, { textAlign: align }]}>
                  {t.termShadowHintText}
                </Text>
              </View>
              <View style={styles.desktopStatus}>
                <View style={[styles.statusDot, online && styles.statusDotOnline]} />
                <Text style={styles.statusText}>{heroStatusBits.join(' · ')}</Text>
              </View>
            </View>

            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.shadowTfBar}
              style={styles.shadowTfBarScroll}
            >
              <View style={styles.shadowTfGroup}>
                <Text style={styles.shadowTfLabel}>{t.termPrimaryWord}</Text>
                {TIMEFRAMES.map((range) => (
                  <Pressable
                    accessibilityRole="button"
                    key={`p-${range}`}
                    style={({ pressed }) => [
                      styles.rangeBtn,
                      tf === range && styles.rangeBtnOn,
                      pressed && {
                        opacity: buttons.pressedOpacity,
                        transform: [{ scale: buttons.pressedScale }],
                      },
                    ]}
                    onPress={() => setTf(range)}
                    accessibilityLabel={`${t.termPrimaryTimeframeA11yPrefix}: ${range}`}
                    accessibilityState={{ selected: tf === range }}
                  >
                    <Text style={[styles.rangeText, tf === range && styles.rangeTextOn]}>{range}</Text>
                  </Pressable>
                ))}
              </View>
              {SHADOW_SLOT_LABELS.map((label, slotIndex) => {
                const slot = slotIndex as 0 | 1 | 2;
                const selected = shadowSlots[slot];
                const enabled = shadowEnabled[slot];
                return (
                  <View
                    key={label}
                    style={[styles.shadowTfGroup, !enabled && styles.shadowTfGroupOff]}
                  >
                    <Pressable
                      onPress={() => toggleShadowSlot(slot)}
                      hitSlop={8}
                      accessibilityRole="switch"
                      accessibilityState={{ checked: enabled }}
                      accessibilityLabel={`${label} ${enabled ? t.enabledWord : t.disabledWord}`}
                      style={({ pressed }) => [
                        styles.shadowToggle,
                        enabled && styles.shadowToggleOn,
                        pressed && {
                          opacity: buttons.pressedOpacity,
                          transform: [{ scale: buttons.pressedScale }],
                        },
                      ]}
                    >
                      <Text
                        style={[styles.shadowToggleText, enabled && styles.shadowToggleTextOn]}
                      >
                        {enabled ? t.termOnWord : t.termOffWord}
                      </Text>
                    </Pressable>
                    <Text style={[styles.shadowTfLabel, !enabled && styles.shadowTfLabelOff]}>
                      {label}
                    </Text>
                    {TIMEFRAMES.map((range) => {
                      const on = selected === range;
                      const locked = range === tf || !enabled;
                      return (
                        <Pressable
                          accessibilityRole="button"
                          key={`${label}-${range}`}
                          style={({ pressed }) => [
                            styles.rangeBtn,
                            on && enabled && styles.shadowSecOn,
                            locked && styles.shadowSecLocked,
                            pressed && {
                              opacity: buttons.pressedOpacity,
                              transform: [{ scale: buttons.pressedScale }],
                            },
                          ]}
                          disabled={locked}
                          accessibilityState={{ disabled: locked }}
                          accessibilityLabel={`${label} ${t.termTimeframeWord} ${range}`}
                          onPress={() => setShadowSlot(slot, range)}
                        >
                          <Text
                            style={[
                              styles.rangeText,
                              on && enabled && styles.shadowSecTextOn,
                              locked && styles.shadowSecTextLocked,
                            ]}
                          >
                            {range}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                );
              })}
            </ScrollView>

            {armedMsg ? (
              <Text style={styles.chartArmed} accessibilityLiveRegion="polite">
                ✓ {armedMsg}
              </Text>
            ) : null}
            <View style={styles.desktopChart}>
              {heroNoRealData ? (
                <ProviderUnavailableNotice
                  symbol={symbol}
                  height={desktopChartHeight}
                  showSwitchHint
                  dataSource={series?.data_source}
                  timeframe={series?.timeframe ?? tf}
                />
              ) : !shownSeries ? (
                <View
                  style={[styles.heroLoading, { height: desktopChartHeight }]}
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityLabel={firstLoadA11y}
                  accessibilityState={{ busy: true }}
                >
                  <ActivityIndicator color={colors.textMuted} />
                  <Text style={styles.heroLoadingText} numberOfLines={2}>
                    {firstLoadText}
                  </Text>
                </View>
              ) : (
                <View accessibilityState={{ busy: chartStale }}>
                <View pointerEvents={chartStale ? 'none' : 'auto'} style={chartStale ? styles.chartStale : undefined}>
                <MatrixChart
                  onChartInteract={setChartTouch}
                  onCreateAlert={alertFromChart}
                  key="shadow-overlay"
                  onToolChange={setTool}
                  // chart-r82a: كتابة «4h»+Enter على الشارت الرئيسي (الويب) تبدّل الفريم كشريط الفريمات تحته.
                  onTimeframeKey={setTf}
                  series={shownSeries}
                  shadowSeries={SHADOW_SLOT_TAGS.flatMap((tag, i) => {
                    if (!shadowEnabled[i] || shadowSlots[i] === tf) return [];
                    const sec = shadowSeries[i];
                    // ظلّ الرمز السابق حتى يصل الجلب الجديد (EURUSD 1.17 فوق USDJPY 157) — لا يُرسم، ولا ظلّ فريمٍ سابق
                    // للخانة (شموع 5m تحت وسم «S 30m» حتى يكتمل جلب الخانات كلها)
                    if (!sec || sec.symbol !== shownSeries.symbol || sec.timeframe !== shadowSlots[i] || (sec.candles?.length ?? 0) < 1)
                      return [];
                    return [sec];
                  })}
                  shadowTags={SHADOW_SLOT_TAGS.flatMap((tag, i) => {
                    if (!shadowEnabled[i] || shadowSlots[i] === tf) return [];
                    const sec = shadowSeries[i];
                    // ظلّ الرمز السابق حتى يصل الجلب الجديد (EURUSD 1.17 فوق USDJPY 157) — لا يُرسم، ولا ظلّ فريمٍ سابق
                    // للخانة (شموع 5m تحت وسم «S 30m» حتى يكتمل جلب الخانات كلها)
                    if (!sec || sec.symbol !== shownSeries.symbol || sec.timeframe !== shadowSlots[i] || (sec.candles?.length ?? 0) < 1)
                      return [];
                    return [tag];
                  })}
                  height={desktopChartHeight}
                  interactive
                  compactUi
                  persistDrawings
                  panSpeed={panSpeed}
                  accent={colors.accent}
                  // شموع الرمز السابق أثناء التحميل: لا يُرسم تيك الرمز الجديد فوقها
                  livePrice={
                    chartStale
                      ? null
                      : livePriceForChart(shownSeries, liveTicks[symbol] ?? null, {
                          tickAsOf: liveTicks[symbol]?.source.as_of ?? null,
                          timeframe: shownSeries.timeframe,
                        })
                  }
                  liveTickSource={chartStale ? null : liveTicks[symbol]?.source ?? null}
                  initialTool={tool}
                  initialLens={lens}
                  initialKind={kind}
                  initialIndicators={indicators}
                  onIndicatorsChange={onChartIndicators}
                />
                </View>
                {chartStale ? (
                  <ActivityIndicator
                    color={colors.textMuted}
                    style={styles.chartStaleSpinner}
                    accessibilityLabel={firstLoadA11y}
                  />
                ) : null}
                </View>
              )}
            </View>

            <View style={styles.rangeBar}>
              <Text style={styles.shadowFooterNote}>
                {[
                  `${t.termPrimaryWord} ${t.tfLabels[tf]}`,
                  ...SHADOW_SLOT_TAGS.flatMap((tag, i) =>
                    shadowEnabled[i] ? [`${tag} ${t.tfLabels[shadowSlots[i]]}`] : []
                  ),
                ].join(' · ')}
              </Text>
              <View style={styles.rangeSpacer} />
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.fullscreenBtn,
                  pressed && {
                    opacity: buttons.pressedOpacity,
                    transform: [{ scale: buttons.pressedScale }],
                  },
                ]}
                onPress={() => openFocus(symbol, tf)}
                accessibilityLabel={t.termOpenFullscreenA11y}
              >
                <Text style={styles.fullscreenText}>{t.termFullscreenLabel}</Text>
              </Pressable>
            </View>
          </View>
        ) : !phone && layoutCount === 1 && layoutShape !== 'shadow' ? (
          <View style={styles.desktopMain}>
            <View style={styles.desktopQuoteBar}>
              <View style={styles.desktopQuoteIdentity}>
                <View>
                  <SymbolPairMenu
                    large
                    value={symbol}
                    onPick={pickSymbol}
                    onLongPress={() => openFocus(symbol, tf)}
                  />
                  <Text style={styles.desktopMarket}>
                    {t.termFxMarketWord} · {t.tfLabels[tf]}
                  </Text>
                </View>
              </View>
              <View style={styles.desktopOhlc}>
                <Text style={styles.desktopOhlcLabel}>{t.priceWord}</Text>
                <Text style={styles.desktopOhlcValue}>{price > 0 && !heroNoRealData ? ltr(formatPrice(price, symbol)) : '—'}</Text>
                {(() => {
                  // كان `(change_pct ?? 0) >= 0` يطبع «+0.00%» أخضر لسالب الصفر ولأي حركة دون 0.005%،
                  // و«+0.00%» أخضر كذلك **بلا بيانات أصلاً** (السلسلة لم تصل)، ويطبع نسبة السلسلة
                  // التجريبية (`mockSeries` بعد فشل الشبكة) كأنها تغيّر السوق. الآن `formatPct`
                  // المعتمدة، واللون من الرقم المطبوع، و«—» حين لا نسبة حقيقية.
                  // و`change_pct` نفسها من أول شمعة محمّلة (≈6 أشهر على D، شهر على 4H) ومجمّدة عند الجلب
                  // بجانب سعر حيّ: EURUSD 4H صاعد أسبوعاً وهابط اليوم كان «+3.33%» أخضر هنا و«−0.09%» بالإطار.
                  // الآن تغيّر اليوم من السعر المطبوع نفسه (`headerChangePct`).
                  // وبلا إغلاق أمس (تبديل الرمز قبل وصول اليومي، فشل/429 حتى إعادة المحاولة، يومي تجريبي، لحظة 17:00 نيويورك)
                  // كان `headerChangePct` يرجع إلى نسبة أول شمعة ⇒ «+3.33%» أخضر مكان «−0.09%» تحت اسم اليوم. «—» كشريط الهاتف.
                  const prevClose = headDailyRefs[symbol.toUpperCase()];
                  const pct =
                    series && !isSyntheticProvenance(series.data_source) && prevClose != null && prevClose > 0
                      ? headerChangePct(series, headTick?.price ?? null, prevClose)
                      : null;
                  const dir = pctDirection(pct);
                  return (
                    <Text
                      style={[
                        styles.desktopChange,
                        {
                          color: dir === 'up' ? colors.bull : dir === 'down' ? colors.bear : colors.textDim,
                        },
                      ]}
                    >
                      {pct != null ? ltr(formatPct(pct)) : '—'}
                    </Text>
                  );
                })()}
                {/* تسعيرة مقلوبة أو bid = 0 لا تُعرض سبريداً موجباً (`quoteBookValid`) */}
                {!heroNoRealData && quote && quote.bid != null && quote.ask != null && quoteBookValid(quote.bid, quote.ask) ? (
                  <Text style={styles.desktopSpread}>
                    {t.termSpreadWord}{' '}
                    {(() => {
                      // بالـpip كلوح العمق (`DomLitePanel`) — الفرق الخام «0.00009» لا يقارَن بسبريد الوسيط
                      // chart-r56: `chartPipSpec` — «USDJPYc»/«XAUUSDm» كانت بلا مواصفة فتطبع الفرق خاماً «0.015»؛ و`pipUnit` كرأس الشارت
                      const sp = quoteSpreadPips(symbol, quote.bid, quote.ask, chartPipSpec);
                      // QA65: بلا pip (BTCUSD/المؤشرات) بمنازل **السعر** — `formatPrice(الفرق)` كان «12.500» بجانب «67420.50»
                      return sp != null ? ltr(`${sp.toFixed(1)} ${pipUnit(lang)}`) : ltr(formatPriceDiff(quote.ask - quote.bid, quote.bid, symbol));
                    })()}{' '}
                    · {t.termBidLabel}{' '}
                    {/* المرجع نفسه للطرفين: نفط حول 100 كان «99.950 / 100.05» */}
                    {ltr(formatPrice(quote.bid, symbol, quote.bid))} · {t.termAskLabel} {ltr(formatPrice(quote.ask, symbol, quote.bid))}
                  </Text>
                ) : null}
              </View>
              <View style={styles.desktopStatus}>
                <View style={[styles.statusDot, online && styles.statusDotOnline]} />
                <Text style={styles.statusText}>{heroStatusBits.join(' · ')}</Text>
              </View>
            </View>

            {armedMsg ? (
              <Text style={styles.chartArmed} accessibilityLiveRegion="polite">
                ✓ {armedMsg}
              </Text>
            ) : null}
            <View style={styles.desktopChart}>
              {heroNoRealData ? (
                <ProviderUnavailableNotice
                  symbol={symbol}
                  height={desktopChartHeight}
                  showSwitchHint
                  dataSource={series?.data_source}
                  timeframe={series?.timeframe ?? tf}
                />
              ) : !shownSeries ? (
                <View
                  style={[styles.heroLoading, { height: desktopChartHeight }]}
                  accessible
                  accessibilityRole="progressbar"
                  accessibilityLabel={firstLoadA11y}
                  accessibilityState={{ busy: true }}
                >
                  <ActivityIndicator color={colors.textMuted} />
                  <Text style={styles.heroLoadingText} numberOfLines={2}>
                    {firstLoadText}
                  </Text>
                </View>
              ) : (
                <View accessibilityState={{ busy: chartStale }}>
                <View pointerEvents={chartStale ? 'none' : 'auto'} style={chartStale ? styles.chartStale : undefined}>
                <MatrixChart
                  onChartInteract={setChartTouch}
                  onCreateAlert={alertFromChart}
                  // chart-r47: الأداة/النوع/العدسة/المؤشرات تُطبَّق بتأثيرات `MatrixChart` — بالمفتاح كانت تعيد بناءه فيضيع التكبير
                  // والتراجع ويقفز لآخر 80 شمعة. و`onToolChange` يُطفئ «ترند» بالشريط الأيسر حين ينتهي الرسم داخل الشارت.
                  // chart-r56: ولا الرمز/الفريم بالمفتاح — `MatrixChart` يعالج تبديلهما بنفسه (الإزاحة، رسومات المفتاح، السجلّ).
                  key="single"
                  onToolChange={setTool}
                  onTimeframeKey={setTf}
                  series={shownSeries}
                  height={desktopChartHeight}
                  interactive
                  compactUi
                  persistDrawings
                  panSpeed={panSpeed}
                  accent={colors.accent}
                  // شموع الرمز السابق أثناء التحميل: لا يُرسم تيك الرمز الجديد فوقها
                  livePrice={
                    chartStale
                      ? null
                      : livePriceForChart(shownSeries, liveTicks[symbol] ?? null, {
                          tickAsOf: liveTicks[symbol]?.source.as_of ?? null,
                          timeframe: shownSeries.timeframe,
                        })
                  }
                  liveTickSource={chartStale ? null : liveTicks[symbol]?.source ?? null}
                  initialTool={tool}
                  initialLens={lens}
                  initialKind={kind}
                  initialIndicators={indicators}
                  onIndicatorsChange={onChartIndicators}
                />
                </View>
                {chartStale ? (
                  <ActivityIndicator
                    color={colors.textMuted}
                    style={styles.chartStaleSpinner}
                    accessibilityLabel={firstLoadA11y}
                  />
                ) : null}
                </View>
              )}
            </View>

            {/* DESIGN-PRO 5.1: الفريم بمكان واحد — `TimeframeBar` بالشريط العلوي (بهذا التخطيط وحده). صفّ الفريمات هنا كان نسخة ثانية
                بلون تأكيد ثانٍ للاختيار نفسه. */}
            <View style={styles.rangeBar}>
              <View style={styles.rangeSpacer} />
              <Pressable
                accessibilityRole="button"
                style={({ pressed }) => [
                  styles.fullscreenBtn,
                  pressed && {
                    opacity: buttons.pressedOpacity,
                    transform: [{ scale: buttons.pressedScale }],
                  },
                ]}
                onPress={() => openFocus(symbol, tf)}
                accessibilityLabel={t.termOpenFullscreenA11y}
              >
                <Text style={styles.fullscreenText}>{t.termFullscreenLabel}</Text>
              </Pressable>
            </View>
          </View>
        ) : !phone && (layoutShape === 'rect' || (layoutShape === 'square' && layoutCount > 1)) ? (
          <View style={styles.rectWorkspace}>
            <FrameSizedGrid
              storageKey="matrix.home.frames.order.v1"
              layoutCount={layoutCount}
              shape={layoutShape === 'rect' ? 'rect' : 'square'}
              onOrderChange={setFrameOrder}
              items={[
                {
                  id: 'DXY',
                  node: (
                    <View style={styles.dxySlotFill}>
                      <ChartFrame
                        onChartInteract={setChartTouch}
                        series={dxy}
                        size="large"
                        accent={colors.accent}
                        label={dxy.symbol}
                        showTimeframes
                        onTimeframeChange={(nextTf) => void changeDxyTf(nextTf)}
                        onSymbolChange={(s) => void changeHeroSymbol(s)}
                        panControls
                        fill
                        panSpeed={panSpeed}
                        liveTick={liveTicks[dxy.symbol] ?? null}
                        onFocus={() => openFocus(heroSymbol, dxyTf)}
                        {...syncPropsFor('DXY')}
                      />
                    </View>
                  ),
                },
                ...frames.map((f, i) => ({
                  id: `pair-${i}`,
                  node: (
                    <ChartFrame
                      onChartInteract={setChartTouch}
                      series={f}
                      size="large"
                      accent={colors.accent}
                      label={f.symbol}
                      showTimeframes
                      panControls
                      fill
                      panSpeed={panSpeed}
                      liveTick={liveTicks[f.symbol] ?? null}
                      onTimeframeChange={(nextTf) => void changeFrameTf(i, nextTf)}
                      onSymbolChange={(s) => void changeFrameSymbol(i, s)}
                      onFocus={() => {
                        pickSymbol(frameSymbols[i], frameTfs[i]);
                        openFocus(frameSymbols[i], frameTfs[i]);
                      }}
                      {...syncPropsFor(`pair-${i}`)}
                    />
                  ),
                })),
              ]}
            />
          </View>
        ) : (
          <ChartScrollLockContext.Provider value={lockPageScroll}>
          <ScrollView
            // a chart being dragged keeps the finger: the page does not scroll until it lifts
            scrollEnabled={!pageScrollLocked}
            style={[
              styles.mainScroll,
              Platform.OS === 'web'
                ? ({ overscrollBehavior: 'contain' } as object)
                : null,
            ]}
            contentContainerStyle={[styles.scrollContent, !phone && styles.scrollFill]}
            refreshControl={
              <RefreshControl
                refreshing={refreshing}
                onRefresh={onRefresh}
                tintColor={colors.textMuted}
              />
            }
          >
            {!phone ? (
              <Text style={[styles.section, { textAlign: align }]}>
                {layoutCount} {t.termSquareFramesHintSuffix}
              </Text>
            ) : null}
            <FrameSizedGrid
              singleId="DXY"
              storageKey="matrix.home.frames.order.v1"
              layoutCount={phone ? 4 : layoutCount}
              shape="square"
              items={[
                {
                  id: 'DXY',
                  node: (
                    <View style={styles.dxySlotFill}>
                      <ChartFrame
                        onChartInteract={setChartTouch}
                        series={dxy}
                        size="large"
                        accent={colors.accent}
                        label={dxy.symbol}
                        showTimeframes
                        onTimeframeChange={(nextTf) => void changeDxyTf(nextTf)}
                        onSymbolChange={(s) => void changeHeroSymbol(s)}
                        phone={phone}
                        panControls
                        fill={phone}
                        panSpeed={panSpeed}
                        liveTick={liveTicks[dxy.symbol] ?? null}
                        onFocus={() => openFocus(heroSymbol, dxyTf)}
                      />
                    </View>
                  ),
                },
                ...frames.map((f, i) => ({
                  id: `pair-${i}`,
                  node: (
                    <ChartFrame
                      onChartInteract={setChartTouch}
                      series={f}
                      size="large"
                      accent={colors.accent}
                      label={f.symbol}
                      showTimeframes
                      phone={phone}
                      panControls
                      fill={phone}
                      panSpeed={panSpeed}
                      liveTick={liveTicks[f.symbol] ?? null}
                      onTimeframeChange={(nextTf) => void changeFrameTf(i, nextTf)}
                      onSymbolChange={(s) => void changeFrameSymbol(i, s)}
                      onFocus={() => {
                        pickSymbol(frameSymbols[i], frameTfs[i]);
                        openFocus(frameSymbols[i], frameTfs[i]);
                      }}
                    />
                  ),
                })),
              ]}
            />
            {!phone ? <Text style={styles.hintMove}>{t.termHintMoveText}</Text> : null}
          </ScrollView>
          </ChartScrollLockContext.Provider>
        )}

        {!phone ? (
          <>
            <WatchlistPanel
              activeSymbol={symbol}
              ticks={tickPrices}
              bases={NO_PRICE_BASES}
              demoTicks={demoTickSymbols}
              onPick={(s) => pickSymbol(s)}
              compact={narrowWatch}
              active={screenFocused}
            />
            <View style={[styles.railDimWrap, chromeDim]}>
              <RightPanelRail
                activePanel={edgePanel}
                onOpenPanel={setEdgePanel}
              />
            </View>
          </>
        ) : null}
      </View>

      <View style={chromeDim}>
        <MatrixBottomDock
          tab={dockTab}
          onTab={setDockTab}
          symbol={symbol}
          timeframe={tf}
          activeTool={tool}
          onTool={(nextTool) => {
            setTool(nextTool);
            if (phone) {
              // لا توجد لوحة رسم جانبية على الهاتف؛ افتح الشارت بملء الشاشة جاهزاً لهذه الأداة
              setDockTab(null);
              openFocus(symbol, tf, { tool: nextTool });
            }
          }}
          activeLens={lens}
          onLens={pickLens}
        />
      </View>

      <MatrixSidePanel
        panel={edgePanel}
        onClose={() => setEdgePanel(null)}
        symbol={symbol}
        timeframe={tf}
        activeIndicators={indicators}
        activeKind={kind}
        onPickDraw={(nextTool) => {
          setTool(nextTool);
          setEdgePanel(null);
        }}
        onToggleIndicator={(id) => {
          applyIndicators(
            indicators.includes(id) ? indicators.filter((x) => x !== id) : [...indicators, id],
            true
          );
        }}
        onPickKind={(k) => {
          pickKind(k);
          setEdgePanel(null);
        }}
      />

      <FocusChartModal
        visible={!!focus}
        symbol={focus?.symbol ?? symbol}
        timeframe={focus?.tf ?? tf}
        onClose={() => setFocus(null)}
        onSymbolChange={pickSymbol}
        initialTool={focus?.tool}
        initialLens={lens}
        initialKind={focus?.kind}
        initialIndicators={focus?.indicators}
      />

      <QuadChartModal
        visible={quadOpen}
        onClose={() => setQuadOpen(false)}
        symbols={[frameSymbols[0], frameSymbols[1], frameSymbols[2], heroSymbol]}
        timeframe={frameTfs[0]}
      />

      <Modal visible={phoneWatchOpen} animationType="none" onRequestClose={() => setPhoneWatchOpen(false)}>
        <SafeAreaView style={styles.phoneWatchModal}>
          <View style={[styles.phoneWatchModalBar, !rtl && styles.phoneWatchModalBarLtr]}>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [
                styles.phoneWatchClose,
                pressed && {
                  opacity: buttons.pressedOpacity,
                  transform: [{ scale: buttons.pressedScale }],
                },
              ]}
              onPress={() => setPhoneWatchOpen(false)}
              hitSlop={8}
              accessibilityLabel={t.termCloseWatchlistA11y}
            >
              <Text style={styles.phoneWatchCloseText}>{t.closeWord}</Text>
            </Pressable>
            <Text style={styles.phoneWatchModalTitle}>{t.termManageWatchlistLabel}</Text>
          </View>
          <WatchlistPanel
            activeSymbol={symbol}
            ticks={tickPrices}
            bases={NO_PRICE_BASES}
            demoTicks={demoTickSymbols}
            onPick={(next) => {
              pickSymbol(next);
              setPhoneWatchOpen(false);
            }}
            fullWidth
            active={screenFocused}
          />
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

/** أيقونة التخطيط المصغّرة: خلايا مربّع 2×2 أو صفّ مستطيلات. */
function LayoutGlyph({
  count,
  shape,
  active,
}: {
  count: FrameLayoutCount;
  shape: FrameLayoutShape;
  active: boolean;
}) {
  const rect = shape === 'rect';
  return (
    <View
      style={[
        styles.layoutSwitchMini,
        rect && count === 2 && styles.layoutSwitchMiniRow,
        rect && count === 3 && styles.layoutSwitchMiniRow3,
        rect && count === 4 && styles.layoutSwitchMiniRow4,
      ]}
    >
      {Array.from({ length: count }).map((_, index) => (
        <View
          key={index}
          style={[
            rect ? styles.layoutSwitchCellRect : styles.layoutSwitchCell,
            rect && count === 2 && styles.layoutSwitchCellRect2,
            rect && count === 3 && styles.layoutSwitchCellRect3,
            rect && count === 4 && styles.layoutSwitchCellRect4,
            active && styles.layoutSwitchCellOn,
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  topBar: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    // DESIGN-PRO 5.5/§1: فاصل واحد — الخطّ السفلي وحده. كان معه `bgElevated` (لون القوائم المنبثقة) فيعلو الشريط على الشارت.
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    zIndex: 80,
    overflow: 'visible',
  },
  topBarPhone: { flexWrap: 'nowrap', paddingVertical: spacing.xs },
  tfScroll: { flexGrow: 0, flexShrink: 1, maxWidth: 520, minWidth: 200 },
  // Anas W2: زرّ التخطيط الواحد وقائمته (نمط `SymbolPairMenu`: غلاف نسبي ولوحة مطلقة تحت الشريط)
  layoutMenuWrap: { position: 'relative', zIndex: 85 },
  layoutMenuTrigger: {
    minWidth: 40,
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  layoutMenuCaret: { color: colors.textMuted, fontWeight: '500', fontSize: 11 },
  layoutMenuPanel: {
    position: 'absolute',
    top: 36,
    left: 0,
    zIndex: 90,
    gap: spacing.xs,
    padding: 8,
    backgroundColor: colors.bgElevated,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  layoutMenuRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  // DESIGN-PRO §2: 11px حدّ أدنى، الحاوية تتّسع («Rectangle»/«چوارچێوە») لا الخطّ يصغر
  layoutMenuRowTag: {
    minWidth: 64,
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '500',
  },
  layoutMenuShadow: {
    height: 32,
    paddingHorizontal: 8,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  timeSyncBtn: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    // DESIGN-PRO §5.5: فاصلٌ واحد — حدٌّ بلا تعبئة وقت السكون، والمختار تعبئة بلا حدّ
    borderWidth: 1,
    borderColor: colors.border,
  },
  // DESIGN-PRO §1 (QA81 DP2): التأكيد بالشريط العلوي لرمز `SymbolPairMenu` وحده — المختار هنا تعبئة محايدة ونصّ أساسي
  timeSyncBtnOn: {
    borderColor: 'transparent',
    backgroundColor: colors.selectedFill,
  },
  timeSyncText: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '500',
  },
  timeSyncTextOn: {
    color: colors.text,
  },
  timeSyncHint: {
    color: colors.textDim,
    fontSize: 11,
    fontWeight: '500',
    maxWidth: 140,
  },
  // DESIGN-PRO §3/5.5: 32 ارتفاع الشريط العلوي (كان 38×34)، وحدّ فقط بلا خلفية ثانية
  layoutSwitchBtn: {
    width: 40,
    height: 32,
    borderRadius: 7,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
    gap: 4,
  },
  layoutSwitchBtnOn: {
    borderColor: colors.textMuted,
    backgroundColor: colors.selectedFill,
  },
  layoutSwitchMini: {
    width: 14,
    height: 14,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 0,
    alignContent: 'center',
  },
  layoutSwitchMiniRow: {
    flexWrap: 'nowrap',
    width: 16,
    height: 9,
  },
  layoutSwitchMiniRow3: {
    flexWrap: 'nowrap',
    width: 18,
    height: 9,
  },
  layoutSwitchMiniRow4: {
    flexWrap: 'nowrap',
    width: 20,
    height: 9,
  },
  layoutSwitchCell: {
    width: 6,
    height: 5,
    borderRadius: 1,
    backgroundColor: colors.textDim,
  },
  layoutSwitchCellRect: {
    width: 6,
    height: 4,
    borderRadius: 1,
    backgroundColor: colors.textDim,
  },
  layoutSwitchCellRect2: {
    width: 7,
    height: 8,
  },
  layoutSwitchCellRect3: {
    width: 5,
    height: 8,
  },
  layoutSwitchCellRect4: {
    width: 4,
    height: 8,
  },
  layoutSwitchCellOn: { backgroundColor: colors.text },
  layoutSwitchNum: { ...numeric, color: colors.textMuted, fontSize: 11, fontWeight: '500' },
  layoutSwitchNumOn: { color: colors.text },
  panSpeedSlot: {
    flexShrink: 0,
    marginHorizontal: 4,
  },
  topDockScroll: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  topDock: { flexDirection: 'row', gap: spacing.xs, paddingHorizontal: 4 },
  // DESIGN-PRO §4: أيقونة فقط (سقط الوسم 7px تحتها) — الاسم في accessibilityLabel؛ 32 ارتفاع الشريط العلوي (§3)
  topBtn: {
    minWidth: 40,
    paddingHorizontal: 4,
    minHeight: 32,
    paddingVertical: spacing.xs,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: colors.border,
  },
  topMark: { color: colors.textMuted, fontSize: 11, fontWeight: '500' },
  topTip: { color: colors.text, fontSize: 11, fontWeight: '500', ...numeric },
  kindRow: { gap: 4, padding: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },  kindChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radii.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bgPanel,
  },
  kindChipOn: { borderColor: colors.textMuted, backgroundColor: colors.selectedFill },
  kindText: { color: colors.textMuted, fontSize: 11, fontWeight: '500' },
  kindTextOn: { color: colors.text },
  workspace: { flex: 1, flexDirection: 'row' },
  // غلاف الحافّة لخفوت §5.6: صفّ كي تمتدّ الحافّة بطول مساحة العمل، و`zIndex` الحافّة نفسها كي تبقى تلميحاتها فوق الشارت
  railDimWrap: { flexDirection: 'row', zIndex: 10 },
  chromeDim: { opacity: 0.4 },
  desktopMain: {
    flex: 1,
    minWidth: 0,
    backgroundColor: colors.chartWorkspaceBg,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.borderSoft,
  },
  desktopQuoteBar: {
    minHeight: 46,
    paddingHorizontal: 12,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    // DESIGN-PRO 5.5: كالشريط العلوي — خطّ سفلي فقط، بلا خلفية `bgElevated`.
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    zIndex: 70,
    overflow: 'visible',
  },
  desktopQuoteIdentity: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, zIndex: 70 },
  desktopMarket: { color: colors.textDim, fontSize: 11, marginTop: 0 },
  desktopOhlc: { flexDirection: 'row', alignItems: 'baseline', gap: 8 },
  desktopOhlcLabel: { color: colors.textDim, fontSize: 11, fontWeight: '500' },
  desktopOhlcValue: { ...numeric, color: colors.text, fontSize: 13, fontWeight: '600' },
  desktopChange: { ...numeric, fontSize: 11, fontWeight: '500' },
  desktopSpread: { ...numeric, color: colors.textDim, fontSize: 11, fontWeight: '500' },
  desktopStatus: { marginLeft: 'auto', flexDirection: 'row', alignItems: 'center', gap: 4 },
  statusDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colors.warn },
  // DESIGN-PRO §1/§5.3: الأخضر للاتجاه فقط — الاتصال السليم نقطة خافتة، والمتدهور وحده `warn`
  statusDotOnline: { backgroundColor: colors.textDim },
  statusText: { ...numeric, color: colors.textDim, fontSize: 11, fontWeight: '500' },
  desktopChart: { flex: 1, paddingHorizontal: 8, paddingTop: 8 },
  heroLoading: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  chartStale: { opacity: 0.35 },
  chartStaleSpinner: { position: 'absolute', top: 40, alignSelf: 'center' },
  heroLoadingText: { color: colors.textMuted, fontSize: 13, textAlign: 'center', paddingHorizontal: spacing.md },
  // §1: تأكيد تسليح التنبيه ليس اتجاه سعر — نصّ أساسي (العلامة ✓ تحمل المعنى)
  chartArmed: {
    ...numeric,
    color: colors.text,
    fontSize: 11,
    fontWeight: '500',
    paddingHorizontal: 8,
    paddingTop: 4,
  },
  shadowHintBox: { flex: 1, minWidth: 0, paddingHorizontal: spacing.sm },
  shadowHintText: {
    color: colors.textDim,
    fontSize: 11,
    fontWeight: '500',
    textAlign: 'right',
  },
  shadowTfBarScroll: {
    maxHeight: 42,
    borderBottomWidth: 1,
    borderBottomColor: colors.borderSoft,
    backgroundColor: colors.controlBg,
  },
  shadowTfBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xs,
    gap: 4,
  },
  shadowTfGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 0,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: 'rgba(148,163,184,0.35)',
    borderRadius: 8,
    backgroundColor: 'rgba(15,23,42,0.55)',
  },
  shadowTfGroupOff: {
    opacity: 0.5,
    borderColor: 'rgba(148,163,184,0.18)',
    backgroundColor: 'rgba(15,23,42,0.28)',
  },
  shadowToggle: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 5,
    borderWidth: StyleSheet.hairlineWidth,
    // DESIGN-PRO §5.5: حدٌّ وحده وقت السكون (كانت تعبئة 12% فوقه)، والمفعَّل تعبئة بلا حدّ
    borderColor: 'rgba(148,163,184,0.4)',
    marginLeft: 0,
    marginRight: 4,
  },
  // DESIGN-PRO §1: بلا أزرق سماوي (لون ثالث لميزة واحدة) ولا تيل — المفعَّل تعبئة محايدة + حدّ ونصّ أساسيان؛
  // التأكيد الوحيد بهذا الشريط هو الإطار الزمني الأساسي النشط (`rangeTextOn`)
  shadowToggleOn: {
    borderColor: 'transparent',
    backgroundColor: colors.selectedFill,
  },
  shadowToggleText: {
    color: colors.textDim,
    fontSize: 11,
    fontWeight: '500',
  },
  shadowToggleTextOn: {
    color: colors.text,
  },
  shadowTfLabel: {
    color: colors.textMuted,
    fontSize: 11,
    fontWeight: '500',
    minWidth: 44,
    textAlign: 'center',
    marginLeft: 4,
    marginRight: 4,
  },
  shadowTfLabelOff: {
    color: colors.textDim,
  },
  shadowSecOn: {
    backgroundColor: 'rgba(148,163,184,0.22)',
    borderRadius: 5,
  },
  shadowSecLocked: { opacity: 0.35 },
  shadowSecTextOn: { color: colors.textMuted },
  shadowSecTextLocked: { color: colors.textDim },
  shadowFooterNote: {
    color: colors.textDim,
    fontSize: 11,
    fontWeight: '500',
  },
  // DESIGN-PRO 5.5: فاصل واحد — الخطّ العلوي وحده (كان معه `bgElevated`، لون القوائم المنبثقة). الارتفاع على شبكة 4 (كان 34).
  rangeBar: {
    height: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    borderTopWidth: 1,
    borderTopColor: colors.borderSoft,
  },
  rangeBtn: { paddingHorizontal: 8, paddingVertical: 4, borderRadius: 5 },
  rangeBtnOn: { backgroundColor: colors.selectedFill },
  rangeText: { color: colors.textDim, fontSize: 11, fontWeight: '500' },
  rangeTextOn: { color: colors.accent },
  rangeSpacer: { flex: 1 },
  fullscreenBtn: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: colors.border,
  },
  fullscreenText: { color: colors.textMuted, fontSize: 11, fontWeight: '500' },
  mainScroll: { flex: 1 },
  rectWorkspace: {
    flex: 1,
    minWidth: 0,
    minHeight: 0,
    padding: spacing.sm,
    backgroundColor: colors.chartWorkspaceBg,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: colors.borderSoft,
  },
  scrollContent: { padding: spacing.sm, gap: spacing.sm, paddingBottom: spacing.sm },
  scrollFill: { flexGrow: 1 },
  section: {
    color: colors.textMuted,
    fontSize: 12,
    fontWeight: '500',
    textAlign: 'right',
    marginTop: 4,
  },
  hintMove: {
    color: colors.textMuted,
    fontSize: 11,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  dxySlotFill: {
    flex: 1,
    height: '100%',
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.borderSoft,
    overflow: 'hidden',
  },
  // W5: `maxHeight: 44` قصّ الأسماء (المحتوى ~50: حشوة الصفّ + الحبّة + الحدّ + السطر). `flexGrow: 0` ⇒ ارتفاع المحتوى، بلا تمدّد عمودي.
  phoneWatch: { flexGrow: 0, borderBottomWidth: 1, borderBottomColor: colors.borderSoft },
  phoneWatchRow: { gap: 4, paddingHorizontal: spacing.sm, paddingVertical: 8 },
  phoneWatchModal: { flex: 1, backgroundColor: colors.bg },
  phoneWatchModalBar: { flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', padding: spacing.sm, borderBottomWidth: 1, borderBottomColor: colors.border },
  phoneWatchModalBarLtr: { flexDirection: 'row' },
  phoneWatchModalTitle: { color: colors.text, fontWeight: '500' },
  phoneWatchClose: { paddingVertical: 8, paddingHorizontal: 12, borderRadius: radii.sm, backgroundColor: colors.selectedFill },
  phoneWatchCloseText: { color: colors.text, fontWeight: '500', fontSize: 12 },
  pill: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    // DESIGN-PRO §5.5: فاصلٌ واحد — حدٌّ بلا تعبئة وقت السكون (كانت `bgPanel` فوقه)
    borderWidth: 1,
    borderColor: colors.border,
  },
  // الرمز المختار هو التأكيد الوحيد بصفّ الرموز: نصّه تيل فوق تعبئة محايدة بلا حدّ (لا حدّ تيل — §1، ولا حدّ+تعبئة — §5.5)
  pillOn: { borderColor: 'transparent', backgroundColor: colors.selectedFill },
  pillText: { color: colors.textMuted, fontWeight: '500', fontSize: 11 },
  pillTextOn: { color: colors.accent },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  pillChg: { ...numeric, color: colors.textDim, fontWeight: '500', fontSize: 11 },
  pillChgUp: { color: colors.bull },
  pillChgDown: { color: colors.bear },
});
