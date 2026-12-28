import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Activity, ArrowRight, Check, Crop, Download, FolderOpen, HardDrive, Images, Laptop, Mic, Music2, Pause, Play, Plus, RotateCcw, Scale, Scissors, ShieldCheck, WandSparkles } from 'lucide-react';
import { MarketingLayout } from '../components/Layout';
import { PlanCards } from '../components/Plans';
import { mkButton, SectionTitle } from '../components/marketing';
import { stickerDef, stickerUrl, STICKERS } from '../lib/stickers';
import { OG_IMAGE, PUBLIC_ROUTES, SITE_NAME, SITE_URL } from '../lib/seo';
import { rememberIntentTemplate } from '../lib/autoPick';
import { SMART_TEMPLATES } from '../lib/templates';
import { FILTER_PRESETS } from '../lib/filters';
import { TRANSITION_TYPES } from '../lib/types';
import { faqs } from '../lib/faq';
import { StylePreview } from '../components/StylePreview';
import musicLibrary from '../../server/music/library.json';

/**
 * 首頁：明亮、以產品為主角的軟體官網。
 * 首屏（編輯器視窗）→ 風格速覽 → AI 功能分頁 → 數字帶 → 本機剪輯 → 三步驟 → 全部功能 → 適合誰 → 方案 → 常見問題 → 紅色收尾帶。
 */
export default function Landing() {
  return (
    <MarketingLayout>
      <StructuredData />
      <Hero />
      <StyleShowcase />
      <TimelineBuild />
      <AiTabs />
      <BeforeAfter />
      <Numbers />
      <LocalFirst />
      <Steps />
      <FeatureList />
      <ForWho />
      <section id="pricing" className="scroll-mt-16 bg-site-band px-4 py-24 sm:px-8">
        <SectionTitle title="先免費剪，需要再升級" sub="新會員註冊就送 7 天專業版，全部功能都能用。之後專業版每月 NT$399，不綁約，隨時可以取消。" />
        <PlanCards />
      </section>
      <Faq />
      <Closing />
    </MarketingLayout>
  );
}

function ProBadge() {
  return <span className="ml-2 inline-block rounded-full bg-site-red-soft px-2 align-[2px] text-[12px] leading-[1.7] font-bold text-site-red-deep">專業版</span>;
}

// ---------- 首屏 ----------

function Hero() {
  return (
    <section className="overflow-hidden px-4 pt-14 pb-20 sm:px-8 lg:pt-20">
      <div className="mx-auto max-w-[1240px] text-center">
        <h1 className="mx-auto max-w-[15em] text-[clamp(40px,6vw,84px)] leading-[1.12] font-black tracking-[-0.02em] text-balance">
          打開瀏覽器，<span className="text-site-red">一次剪好</span>一支短影音
        </h1>
        <p className="mx-auto mt-6 max-w-[36em] text-[18px] leading-[1.8] text-site-soft">
          <strong className="font-bold text-site-ink">片刻剪趣是一個在瀏覽器執行的免費線上短影音剪輯工具</strong>
          ，提供 AI 自動繁體中文字幕、智能口播（自動剪掉空拍與口誤）、台灣腔文字轉語音等功能。把手機拍的影片拖進來，片刻剪趣會剪掉沒人說話的空拍、上好字幕，再依內容加上特寫、轉場和動畫，你只要挑版本、微調就能發佈。影片留在你的電腦，不必上傳。
        </p>
        <div className="mt-9 flex flex-col items-center justify-center gap-3 sm:flex-row">
          <Link to="/register" className={mkButton('red', 'lg')}>
            免費開始剪輯 <ArrowRight className="size-5" />
          </Link>
          <a href="#ai" className={mkButton('outline', 'lg')}>
            看 AI 怎麼剪
          </a>
        </div>
        <p className="mt-4 text-[14px] text-site-mute">免費註冊即享 7 天專業版・不需信用卡</p>

        <div className="relative mx-auto mt-16 max-w-[1100px]">
          <div className="overflow-hidden rounded-[22px] border border-site-line bg-white shadow-site">
            <div className="flex h-9 items-center gap-1.5 border-b border-site-line bg-site-band px-4" aria-hidden>
              <span className="size-2.5 rounded-full bg-[#ff5f57]" />
              <span className="size-2.5 rounded-full bg-[#febc2e]" />
              <span className="size-2.5 rounded-full bg-[#28c840]" />
              <span className="ml-3 rounded-full bg-white px-3 py-0.5 text-[11px] text-site-mute">片刻剪趣編輯器</span>
            </div>
            <picture>
              <source media="(max-width: 639px)" srcSet="/editor-demo-mobile.jpg" width={920} height={1684} />
              <img
                src="/editor-demo.jpg"
                width={1440}
                height={900}
                alt="片刻剪趣編輯器實際畫面：時間軸上有三段小吃影片、轉場、三句字幕與一張「超好吃」貼紙，預覽畫面是烤香腸與黃色字幕"
                className="block h-auto w-full"
              />
            </picture>
          </div>
          {/* 浮動標籤：自動剪輯做了什麼（示範數字） */}
          <Chip className="top-[18%] -left-3 hidden lg:flex" icon={<Scissors className="size-4" />} text="剪掉空拍 4 段" num="−11.6 秒" />
          <Chip className="top-[44%] -right-4 hidden lg:flex" icon={<WandSparkles className="size-4" />} text="自動字幕" num="6 句" />
          <Chip className="-bottom-5 left-1/2 -translate-x-1/2" icon={<HardDrive className="size-4" />} text="影片留在你的電腦" />
        </div>
      </div>
    </section>
  );
}

function Chip({ className, icon, text, num }: { className: string; icon: React.ReactNode; text: string; num?: string }) {
  return (
    <div className={`absolute flex items-center gap-2 rounded-full border border-site-line bg-white px-4 py-2.5 text-[14px] font-bold whitespace-nowrap shadow-site ${className}`}>
      <span className="grid size-7 place-items-center rounded-full bg-site-red-soft text-site-red">{icon}</span>
      {text}
      {num && <span className="num text-site-red">{num}</span>}
    </div>
  );
}

// ---------- 風格速覽 ----------

/** 這裡獨立宣告，避免依賴檔案後段才初始化的 photo()（module 頂層常數照執行順序初始化，提早用會是 undefined） */
const showcasePhoto = (id: string) => `https://images.unsplash.com/photo-${id}?w=540&h=960&fit=crop&q=70&auto=format`;

const SHOWCASE_STYLES: { id: string; photo: string; alt: string; text: string }[] = [
  { id: 'food', photo: showcasePhoto('1593960548354-62d1b5c9d542'), alt: '攤販在烤架上翻烤香腸', text: '必吃美食！' },
  { id: 'talk', photo: showcasePhoto('1478737270239-2f02b77fc618'), alt: '錄音室麥克風特寫', text: '重點來了' },
  { id: 'hype', photo: showcasePhoto('1759674861540-afed9f86f94a'), alt: '跑者衝刺的動態殘影', text: '全力衝刺！' },
  { id: 'cute', photo: showcasePhoto('1598875706250-21faaf804361'), alt: '吐舌微笑的黃金獵犬', text: '太可愛了吧' },
  { id: 'travel', photo: showcasePhoto('1622932720890-15cdc9364a55'), alt: '夕陽下的海浪與沙灘', text: '美到不想走' },
  { id: 'minimal', photo: showcasePhoto('1605187151664-9d89904d62d0'), alt: '床上的拿鐵咖啡與書', text: '慢下來' },
  { id: 'motivate', photo: showcasePhoto('1779922811108-245a9403ef44'), alt: '登山者站在日出山頂剪影', text: '你做到了！' },
  { id: 'story', photo: showcasePhoto('1453828423292-392a660a502f'), alt: '木箱裡的黑白老照片', text: '好久不見' },
  { id: 'citypop', photo: showcasePhoto('1608690158878-1a96b29b455b'), alt: '夜晚霓虹燈反射在溼漉漉的街道', text: '城市不打烊' },
  { id: 'tech', photo: showcasePhoto('1496181133206-80ce9b88a853'), alt: '桌上闔著的筆電特寫', text: '開箱啦' },
  { id: 'kids', photo: showcasePhoto('1614655652730-7ad98f6d8d0c'), alt: '小孩躺在草地上大笑', text: '好好玩喔' },
  { id: 'camp', photo: showcasePhoto('1470246973918-29a93221c455'), alt: '星空下森林裡發光的帳篷', text: '今晚紮營' },
  { id: 'zenstyle', photo: showcasePhoto('1764590385590-b07c0b0d9f66'), alt: '湖邊沙灘上疊起的石頭', text: '放輕鬆' },
  { id: 'wedding', photo: showcasePhoto('1683039676974-420cfd6625ca'), alt: '新人在綠色藤蔓前依偎對望', text: '我願意' },
  { id: 'neonparty', photo: showcasePhoto('1630833767746-303744f1afc0'), alt: '夜店裡模糊的彩色霓虹燈光軌跡', text: '嗨起來！' },
  { id: 'festival', photo: showcasePhoto('1603910234616-3b5f4a6be2b4'), alt: '演唱會上飄落的紫色彩帶與歡呼人群', text: '一起歡呼' },
  { id: 'pool', photo: showcasePhoto('1591285713698-598d587de63e'), alt: '泳池邊漂浮的黃色游泳圈', text: '消暑一夏' },
  { id: 'springbloom', photo: showcasePhoto('1538943186303-104afadcbb16'), alt: '盛開的粉色櫻花特寫', text: '花開了！' },
  { id: 'puppyplay', photo: showcasePhoto('1761583780303-f4e89f7b2bd4'), alt: '小狗在草地上奔跑跳躍', text: '放電時間' },
  { id: 'beachsunset', photo: showcasePhoto('1608294639728-1bdf05258600'), alt: '夕陽下沙灘上的人影剪影', text: '日落時分' },
  { id: 'graduation', photo: showcasePhoto('1496317899792-9d7dbcd928a1'), alt: '畢業生開心拋起學士帽', text: '畢業快樂' },
  { id: 'midnightcity', photo: showcasePhoto('1774979300738-5c8c05e1db6b'), alt: '高樓俯瞰的午夜城市燈火', text: '夜未眠' },
];

function ShowcaseCard({ s }: { s: (typeof SHOWCASE_STYLES)[number] }) {
  const t = SMART_TEMPLATES.find((x) => x.id === s.id)!;
  return (
    <div className="relative aspect-[9/16] w-[150px] shrink-0 overflow-hidden rounded-2xl bg-site-ink sm:w-[172px]">
      <img src={s.photo} alt={s.alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-0 bg-gradient-to-t from-site-ink/70 via-transparent to-site-ink/35" />
      <span className="absolute top-2.5 left-2.5 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-site-ink">{t.name}</span>
      <span className="absolute top-2.5 right-2.5 rounded-full bg-site-ink/55 px-2 py-0.5 text-[10px] font-bold text-white">示範</span>
      <div className="absolute inset-x-0 top-[18%] flex justify-center px-2 text-center">
        <StylePreview style={t.flower} text={s.text} size={17} />
      </div>
    </div>
  );
}

function StyleShowcase() {
  const reduced = usePrefersReducedMotion();
  return (
    <section className="px-4 pb-24 sm:px-8">
      <SectionTitle title="套一款模板，風格立刻到位" sub={`${SMART_TEMPLATES.length} 款智能剪輯模板，字幕、花字、濾鏡、配樂都配好了，以下用素材庫的示範照片看看效果（非真實使用者影片）。`} />
      {reduced ? (
        <div className="mx-auto flex max-w-[1180px] gap-4 overflow-x-auto pb-2">
          {SHOWCASE_STYLES.map((s) => (
            <ShowcaseCard key={s.id} s={s} />
          ))}
        </div>
      ) : (
        <div className="mx-auto max-w-[1180px] overflow-hidden">
          <div className="marquee-track flex w-max gap-4">
            {[...SHOWCASE_STYLES, ...SHOWCASE_STYLES].map((s, i) => (
              <ShowcaseCard key={`${s.id}-${i}`} s={s} />
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- AI 功能分頁 ----------

const AI_TABS = [
  {
    id: 'oneclick',
    label: '一鍵自動剪輯',
    title: '一個按鈕，從粗剪到配樂全部做好',
    body: '不用先選模板：自動剪掉空拍和「嗯、啊」，幾乎一樣的整句重講只留後面那次，辨識繁體中文字幕，再依內容挑出最像的模板，把重點句做成花字，配樂和音效也依內容與語速一起配好。每一項之後都能再調整，也能一鍵復原。',
    points: ['剪空拍與整句重講', '依內容自動挑模板與花字', '配樂、音效自動配好'],
  },
  {
    id: 'mix',
    label: '智能混剪',
    title: '一次丟多支素材，AI 幫你接好',
    body: '把拍好的好幾支素材一次丟進來，AI 自動幫每一支挑一段：有講話的留講話段，沒講話的留畫面動態最多的一段，接成一支影片，順便帶字幕。接完還能再到「智能剪輯」套模板、調整順序。',
    points: ['一次選多支素材', '自動判斷講話／動態', '接好自動帶字幕'],
  },
  {
    id: 'auto',
    label: '上傳後自動剪輯',
    title: '加入影片，空拍和字幕自動處理好',
    body: '剪掉沒人說話的空拍與「嗯、啊」，自動上繁體中文字幕，再依聲音起伏加上特寫、運鏡、轉場和貼紙。剪輯前、剪輯後兩個版本讓你挑。',
    points: ['剪空拍、剪口誤', '自動字幕', '特寫、轉場、貼紙'],
  },
  {
    id: 'subs',
    label: 'AI 字幕',
    title: '繁體中文字幕，逐字對準說話時間',
    body: '語音辨識在你的瀏覽器裡執行，產生繁體中文字幕並記下每個字的時間。可以做成卡拉 OK 逐字亮起，也能貼上講稿自動對時，字幕不會有錯字。',
    points: ['逐字時間', '卡拉 OK 字幕', '貼上講稿自動對時'],
  },
  {
    id: 'text',
    label: '文字剪輯',
    title: '刪掉一句話，影片就剪掉那一段',
    body: '字幕變成一份逐字稿。點選要刪的字或句子按剪掉，那段畫面和聲音同步刪除，後面的內容自動往前補，剪片就像改稿。用語音辨識產生字幕（專業版）時，還會列出可能重講的段落和「再一次」這類指導語，聽過再決定要不要剪。',
    points: ['點字就剪', '提示重講段落', '一鍵選語助詞', '可以復原'],
  },
  {
    id: 'tpl',
    label: '智能剪輯模板',
    title: '選一個模板，一鍵剪好',
    body: '剪空拍、上字幕之後，依模板換上字幕樣式，把重點句做成花字，配上音樂、音效和濾鏡。剪完每一項都能再調整。',
    points: [`${SMART_TEMPLATES.length} 個模板`, '花字、配樂、音效', '再套用不會越疊越多'],
  },
  {
    id: 'dual',
    label: '雙語字幕',
    title: '一鍵加上英文字幕',
    body: '把字幕翻成英文，顯示在原文下方、字小一點。翻譯在瀏覽器裡執行，每一句都能再修改，匯出 SRT／VTT 也一併帶上。',
    points: ['中文＋英文', '逐句修改', '匯出字幕檔'],
  },
  {
    id: 'suggest',
    label: '智慧建議',
    title: '剪完之後，AI 再幫你挑出能更好的地方',
    body: '開場畫面太靜、鏡頭銜接太像、配音大小不一、直式裁切切到重點以外的地方——這些容易漏掉的細節，AI 會主動抓出來提醒你，一鍵套用或自己調整都可以，免費版就能用。',
    points: ['建議清單：開場、字幕、配樂一鍵處理', '智能取景自動抓重點', '朗讀音量自動拉齊'],
  },
] as const;

export function AiTabs() {
  const [tab, setTab] = useState<(typeof AI_TABS)[number]['id']>('oneclick');
  const t = AI_TABS.find((x) => x.id === tab)!;
  return (
    <section id="ai" className="scroll-mt-16 bg-site-band px-4 py-24 sm:px-8">
      <SectionTitle title={<>交給 AI，<span className="marker">剪片快很多</span></>} sub="最花時間的剪空拍、上字幕、對時間，片刻剪趣都能先幫你做好。標示「專業版」的功能，新會員試用期間都能用；沒標示的免費就能用。" />
      <div className="mx-auto max-w-[1180px]">
        <div className="mx-auto flex w-fit max-w-full gap-1 overflow-x-auto rounded-full border border-site-line bg-white p-1.5" role="tablist" aria-label="AI 功能">
          {AI_TABS.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={x.id === tab}
              onClick={() => setTab(x.id)}
              className={`shrink-0 rounded-full px-4 py-2 text-[15px] font-bold transition-colors ${x.id === tab ? 'bg-site-ink text-white' : 'text-site-soft hover:text-site-ink'}`}
            >
              {x.label}
            </button>
          ))}
        </div>
        <div className="mt-10 grid items-center gap-10 rounded-[28px] bg-white p-6 sm:p-10 lg:grid-cols-[1fr_1.1fr] lg:gap-14" role="tabpanel">
          <div>
            <h3 className="text-[clamp(26px,2.6vw,36px)] leading-[1.25] font-black">
              {t.title}
              {t.id !== 'suggest' && t.id !== 'text' && <ProBadge />}
            </h3>
            <p className="mt-4 text-[16px] leading-[1.85] text-site-soft">{t.body}</p>
            <ul className="mt-6 space-y-2.5">
              {t.points.map((p) => (
                <li key={p} className="flex items-center gap-2.5 text-[15px] font-bold">
                  <span className="grid size-5 place-items-center rounded-full bg-site-red text-white">
                    <Check className="size-3" strokeWidth={3.5} />
                  </span>
                  {p}
                </li>
              ))}
            </ul>
            <Link to="/register" className={mkButton('red', 'md', 'mt-8')}>
              免費試用 <ArrowRight className="size-4" />
            </Link>
          </div>
          <div className="min-w-0">
            {tab === 'mix' && <MixMock />}
            {(tab === 'oneclick' || tab === 'auto') && <EditDemo />}
            {tab === 'subs' && <SubsMock />}
            {tab === 'text' && <TranscriptMock />}
            {tab === 'tpl' && <TemplatesMock />}
            {tab === 'dual' && <DualMock />}
            {tab === 'suggest' && <SuggestMock />}
          </div>
        </div>
      </div>
    </section>
  );
}

/** 時間軸生成示意：一鍵自動剪輯做完後，各軌道依序長出來（示範排列，不是真實專案） */
const BUILD_TRACKS: { name: string; color: string; blocks: [left: number, width: number, order: number, text?: string][] }[] = [
  { name: '花字', color: 'bg-[#ff7a59] text-white', blocks: [[2, 16, 8, '必吃！'], [54, 18, 9, '超便宜']] },
  { name: '字幕', color: 'bg-[#ffe14a] text-site-ink', blocks: [[0, 22, 4, '今天吃這攤'], [23, 25, 5, '老闆在備料'], [49, 27, 6, '香腸滋滋響'], [77, 23, 7, '快來試試']] },
  { name: '空鏡', color: 'bg-[#7aa8ff] text-white', blocks: [[28, 14, 10], [66, 13, 11]] },
  { name: '主軌', color: 'bg-site-ink text-white', blocks: [[0, 22, 0, '片段 1'], [23, 25, 1, '片段 2'], [49, 27, 2, '片段 3'], [77, 23, 3, '片段 4']] },
  { name: '配樂', color: 'bg-[#2fbf93] text-white', blocks: [[0, 100, 12, '依內容挑的配樂']] },
  { name: '音效', color: 'bg-[#b48cff] text-white', blocks: [[22, 4, 13], [48, 4, 14], [76, 4, 15]] },
];
const BUILD_STEPS = ['剪掉空拍與口誤', '辨識字幕', '做花字、蓋空鏡', '配樂與音效'];
const BUILD_LAST = 15;

function TimelineBuild() {
  const reduced = usePrefersReducedMotion();
  const [tick, setTick] = useState(BUILD_LAST);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (reduced) {
      setPlaying(false);
      setTick(BUILD_LAST);
    }
  }, [reduced]);
  useEffect(() => {
    if (!playing || reduced) return;
    // 全部長出來後停一下再重播
    const t = setTimeout(() => setTick((n) => (n >= BUILD_LAST ? -1 : n + 1)), tick >= BUILD_LAST ? 2600 : 320);
    return () => clearTimeout(t);
  }, [tick, playing, reduced]);
  const step = tick < 3 ? 0 : tick < 7 ? 1 : tick < 11 ? 2 : 3;
  return (
    <section className="px-4 pb-24 sm:px-8">
      <SectionTitle title="按一下，時間軸自己排好" sub="專業版的一鍵自動剪輯依序處理：剪空拍、上字幕、做花字、配樂和音效，每一段之後都能再調整。以下是示意動畫。" />
      <div className="mx-auto max-w-[1000px] rounded-[28px] bg-site-band p-5 sm:p-8">
        <div className="flex flex-wrap items-center gap-2">
          {BUILD_STEPS.map((label, i) => (
            <span key={label} className={`rounded-full px-3 py-1 text-[13px] font-bold ${i <= step && tick >= 0 ? 'bg-site-ink text-white' : 'bg-white text-site-mute'}`}>
              {label}
            </span>
          ))}
          {!reduced && (
            <button type="button" onClick={() => setPlaying((p) => !p)} className="ml-auto grid size-8 place-items-center rounded-full border border-site-line bg-white" aria-label={playing ? '暫停動畫' : '播放動畫'}>
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
          )}
        </div>
        <div className="mt-5 space-y-1.5" role="img" aria-label="示意：時間軸上依序出現主軌片段、字幕、花字、空鏡、配樂與音效">
          {BUILD_TRACKS.map((t) => (
            <div key={t.name} className="flex items-center gap-2">
              <span className="w-9 shrink-0 text-[12px] font-bold text-site-soft">{t.name}</span>
              <div className="relative h-7 flex-1 overflow-hidden rounded-lg bg-white">
                {t.blocks.map(([left, width, order, text]) => (
                  <span
                    key={order}
                    className={`absolute inset-y-0.5 truncate rounded-md px-1.5 text-[11px] leading-6 font-bold transition-all duration-300 motion-reduce:transition-none ${t.color} ${tick >= order ? 'scale-100 opacity-100' : 'scale-90 opacity-0'}`}
                    style={{ left: `${left}%`, width: `calc(${width}% - 2px)` }}
                  >
                    {text}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-[12px] text-site-mute">空鏡需要素材庫裡有另外上傳、還沒用到的影片或照片。</p>
      </div>
    </section>
  );
}

/** 剪前剪後對照：拖曳滑桿，空拍和「嗯、啊」逐漸被剪掉、字幕浮現（示範數字，用的是下面時間軸示意的同一份資料） */
function BeforeAfter() {
  const [p, setP] = useState(0);
  const widths = SEGMENTS.map((s) => (s.cut ? s.len * (1 - p) : s.len));
  const seconds = widths.reduce((n, w) => n + w, 0);
  const done = p >= 0.995;
  return (
    <section className="px-4 py-24 sm:px-8">
      <SectionTitle title="剪前、剪後，拖一下就看懂" sub="同一支 42 秒的口播：拖曳滑桿，看空拍和「嗯、啊」怎麼被剪掉、字幕怎麼浮現。以下是示範數字，實際依你的影片而定。" />
      <div className="mx-auto max-w-[900px] rounded-[28px] border border-site-line bg-white p-6 sm:p-10">
        <div className="flex items-baseline justify-between">
          <span className="text-[15px] font-bold text-site-soft">{done ? '剪輯後' : p <= 0.005 ? '剪輯前' : '剪輯中'}</span>
          <span className="num text-[clamp(32px,5vw,52px)] leading-none font-extrabold text-site-red">
            {seconds.toFixed(1)}
            <span className="ml-1 text-[18px] font-bold text-site-ink">秒</span>
          </span>
        </div>
        <div className="mt-6 flex h-16 gap-0.5 overflow-hidden rounded-xl bg-site-band p-1" aria-hidden>
          {SEGMENTS.map((s, i) => (
            <div
              key={i}
              className={`min-w-0 rounded-md ${s.cut === 'silence' ? 'border border-dashed border-site-red bg-site-red-soft' : s.cut === 'filler' ? 'bg-amber-200' : 'bg-site-ink'}`}
              style={{ flexGrow: widths[i], flexBasis: 0, opacity: s.cut ? 1 - p * 0.6 : 1 }}
            />
          ))}
        </div>
        <div className="mt-3 flex flex-wrap gap-2" style={{ opacity: p, minHeight: 32 }} aria-hidden={p < 0.3}>
          {CLIPS.map((c) => (
            <span key={c.caption} className="rounded-full bg-site-ink px-3 py-1 text-[13px] font-bold text-[#ffe14a]">
              {c.caption}
            </span>
          ))}
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(p * 100)}
          onChange={(e) => setP(Number(e.target.value) / 100)}
          aria-label="剪輯前到剪輯後"
          aria-valuetext={`${seconds.toFixed(1)} 秒`}
          className="mt-6 w-full accent-[#d42c22]"
        />
        <div className="mt-1 flex justify-between text-[13px] font-bold text-site-soft">
          <span>剪前 42.0 秒</span>
          <span>剪後 29.0 秒</span>
        </div>
        <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-1.5 text-[13px] text-site-soft">
          <li className="flex items-center gap-1.5"><span className="size-3 rounded-sm border border-dashed border-site-red bg-site-red-soft" />空拍 4 段，共 11.6 秒</li>
          <li className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-amber-200" />「嗯、啊」2 處，共 1.4 秒</li>
          <li className="flex items-center gap-1.5"><span className="size-3 rounded-sm bg-site-ink" />保留的說話內容</li>
        </ul>
      </div>
    </section>
  );
}

/** 自動剪輯示範：手機播放效果，旁邊列出剪輯項目，點一項只播那個效果 */
function EditDemo() {
  const reduced = usePrefersReducedMotion();
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [run, setRun] = useState(0);
  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => {
      setActive((a) => (a + 1) % LINES.length);
      setRun((r) => r + 1);
    }, STEP_MS);
    return () => clearTimeout(t);
  }, [playing, active]);
  const pick = (i: number) => {
    setActive(i);
    setPlaying(false);
    setRun((r) => r + 1);
  };
  const line = LINES[active];
  return (
    <div className="flex flex-col items-center gap-6 sm:flex-row sm:items-start sm:justify-center">
      <div className="w-[min(240px,70vw)] shrink-0">
        <Phone effect={line.id} clip={line.clip} run={run} />
        <Timeline effect={line.id} run={run} />
      </div>
      <div className="w-full max-w-[280px]">
        <ol className="space-y-1" aria-label="自動剪輯做了哪些事，點一項看效果">
          {LINES.map((l, i) => {
            const on = i === active;
            return (
              <li key={l.id}>
                <button
                  type="button"
                  onClick={() => pick(i)}
                  aria-pressed={on}
                  className={`flex w-full items-baseline justify-between gap-2 rounded-xl px-3 py-2 text-left text-[14px] transition-colors ${on ? 'bg-site-red text-white' : 'hover:bg-site-band'}`}
                >
                  <span className="font-bold">{l.label}</span>
                  <span className={`num shrink-0 text-[13px] ${on ? '' : 'text-site-mute'}`}>{l.amount ?? l.qty}</span>
                </button>
              </li>
            );
          })}
        </ol>
        <div className="mt-3 flex items-center justify-between gap-2 px-3">
          <span className="text-[12px] text-site-mute">點一項只播那個效果・數字為示範</span>
          <span className="flex gap-1">
            <button type="button" onClick={() => setPlaying(!playing)} className="grid size-8 place-items-center rounded-full hover:bg-site-band" aria-label={playing ? '暫停示範' : '繼續播放示範'}>
              {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <button
              type="button"
              onClick={() => (setActive(0), setPlaying(true), setRun((r) => r + 1))}
              className="grid size-8 place-items-center rounded-full hover:bg-site-band"
              aria-label="從頭重播示範"
            >
              <RotateCcw className="size-4" />
            </button>
          </span>
        </div>
      </div>
    </div>
  );
}

function Phone({ effect, clip, run }: { effect: Effect; clip: number; run: number }) {
  const c = CLIPS[clip];
  const motion = effect === 'punch' ? 'demo-punch 0.22s cubic-bezier(0.2,0.9,0.3,1) both' : effect === 'zoom' ? `demo-zoom ${STEP_MS}ms linear both` : undefined;
  const caption =
    effect === 'subs' ? { animation: 'demo-type 1.1s steps(12) both' } : effect === 'anim' ? { animation: 'demo-pop 0.45s cubic-bezier(0.2,0.9,0.3,1) both' } : undefined;
  return (
    <div className="rounded-[32px] bg-site-ink p-[7px] shadow-site">
      <div className="relative aspect-[9/16] overflow-hidden rounded-[26px] bg-site-band" role="img" aria-label={`示範畫面：${c.alt}，字幕「${c.caption}」`}>
        {CLIPS.map((x, i) => (
          <img
            key={i === clip ? `${i}-${run}` : i}
            src={x.src}
            alt=""
            loading="lazy"
            className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-300 ${i === clip ? 'opacity-100' : 'opacity-0'}`}
            style={i === clip && motion ? { animation: motion } : undefined}
          />
        ))}
        {effect === 'trans' && <div key={`f${run}`} className="absolute inset-0 bg-white" style={{ animation: 'demo-flash 0.6s ease-out both' }} />}
        {effect === 'sticker' && (
          <img key={`s${run}`} src={stickerUrl(stickerDef('badge-yummy')!)} alt="" className="absolute top-[13%] right-[7%] w-[34%] rotate-6" style={{ animation: 'demo-pop 0.5s cubic-bezier(0.2,0.9,0.3,1) both' }} />
        )}
        <div className="absolute inset-x-3 bottom-[15%] text-center">
          <span key={`c${run}`} className="inline-block text-[18px] leading-tight font-black text-white [-webkit-text-stroke:6px_var(--color-site-ink)] [paint-order:stroke]" style={caption}>
            {c.caption}
          </span>
        </div>
        <span className="absolute top-4 left-4 rounded-full bg-site-ink/70 px-2 py-0.5 text-[11px] text-white">示範</span>
      </div>
    </div>
  );
}

function Timeline({ effect, run }: { effect: Effect; run: number }) {
  const cutting = effect === 'cut' || effect === 'filler' || effect === 'retake';
  const [collapsed, setCollapsed] = useState(true);
  useEffect(() => {
    if (!cutting) return setCollapsed(true);
    setCollapsed(false);
    const t = setTimeout(() => setCollapsed(true), 700);
    return () => clearTimeout(t);
  }, [cutting, run]);
  return (
    <div className="mt-4" aria-hidden>
      <div className="flex h-5 gap-[2px] overflow-hidden rounded-md">
        {SEGMENTS.map((s, i) => {
          const gone = !!s.cut && collapsed;
          return (
            <span
              key={i}
              className={`h-full transition-[flex-grow,opacity] duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] ${
                s.cut ? 'bg-[repeating-linear-gradient(135deg,var(--color-site-red-soft)_0_4px,var(--color-site-red)_4px_5px)]' : 'bg-site-ink'
              } ${gone ? 'opacity-0' : ''}`}
              style={{ flexGrow: gone ? 0.0001 : s.len, flexBasis: 0 }}
            />
          );
        })}
      </div>
      <div className="mt-2 flex justify-between text-[12px] text-site-mute">
        <span className="num">{collapsed ? '剪好 00:29' : '原始 00:42'}</span>
        <span>{cutting && !collapsed ? '剪掉空拍中…' : '可以發佈了'}</span>
      </div>
    </div>
  );
}

/** AI 字幕示範：卡拉 OK 逐字亮起 */
function SubsMock() {
  const words = ['如果', '我', '給', '你', '一個', '不用', '離職', '就能', '開始', '的', '副業'];
  const [n, setN] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setN((x) => (x + 1) % (words.length + 3)), 380);
    return () => clearInterval(t);
  }, [words.length]);
  return (
    <div className="relative mx-auto aspect-[4/3] max-w-[520px] overflow-hidden rounded-[22px]" role="img" aria-label="示範：字幕依說話時間逐字亮起">
      <img src={CLIPS[1].src} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-x-4 bottom-[12%] text-center text-[clamp(18px,2.2vw,26px)] leading-snug font-black [-webkit-text-stroke:6px_var(--color-site-ink)] [paint-order:stroke]">
        {words.map((w, i) => (
          <span key={i} className={i < n ? 'text-site-sun' : 'text-white'}>
            {w}
          </span>
        ))}
      </div>
      <span className="absolute top-4 left-4 rounded-full bg-site-ink/70 px-2 py-0.5 text-[11px] text-white">示範</span>
    </div>
  );
}

/** 文字剪輯示範：逐字稿上刪掉的字有刪除線 */
function TranscriptMock() {
  const rows: [string, boolean][][] = [
    [['如果我給你', false], ['嗯', true], ['一個不用離職', false]],
    [['就能開始的副業', false], ['然後那個', true]],
    [['你最想了解什麼？', false]],
  ];
  return (
    <div className="mx-auto max-w-[520px] rounded-[22px] border border-site-line bg-white p-6" role="img" aria-label="示範：逐字稿上刪掉的字會從影片剪掉">
      <div className="flex items-center justify-between border-b border-site-line pb-3 text-[13px] font-bold text-site-soft">
        <span>逐字稿</span>
        <span className="rounded-full bg-site-red px-3 py-1 text-white">剪掉 2 段・1.1 秒</span>
      </div>
      <div className="mt-4 flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-3 py-2.5 text-[13px] text-amber-900">
        <span>
          <b>可能要剪的段落</b>
          <span className="ml-2">00:12 重講・指導語</span>
        </span>
        <span className="shrink-0 font-bold">試聽　選取</span>
      </div>
      <div className="mt-4 space-y-4 text-[19px] leading-relaxed font-bold">
        {rows.map((r, i) => (
          <p key={i}>
            <span className="mr-3 align-middle text-[12px] font-medium text-site-mute num">00:0{i * 2}</span>
            {r.map(([t, cut], j) =>
              cut ? (
                <span key={j} className="rounded bg-site-red-soft px-0.5 text-site-red line-through decoration-2">
                  {t}
                </span>
              ) : (
                <span key={j}>{t}</span>
              ),
            )}
          </p>
        ))}
      </div>
      <p className="mt-5 text-[12px] text-site-mute">示範</p>
    </div>
  );
}

/** 智能剪輯模板示範：模板的花字與字幕樣式 */
function TemplatesMock() {
  // 模板很多，全部攤開會把這個分頁拉得很長，先看幾個，想看再展開
  const [all, setAll] = useState(false);
  return (
    <div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
      {(all ? SMART_TEMPLATES : SMART_TEMPLATES.slice(0, 6)).map((t) => (
        <div key={t.id} className="overflow-hidden rounded-2xl border border-site-line bg-white">
          <div className="grid aspect-[4/3] place-items-center content-center gap-1 px-2" style={{ background: t.swatch }} aria-hidden>
            <StylePreview style={t.flower} text="超好吃！" size={22} />
            <StylePreview style={t.caption} text="字幕長這樣" size={12} />
          </div>
          <div className="px-3 py-2.5">
            <div className="text-[15px] font-black">{t.name}</div>
            <div className="mt-0.5 flex items-center gap-1 truncate text-[12px] text-site-mute"><Music2 className="size-3 shrink-0" aria-hidden />{TRACK_TITLE.get(t.music) ?? '—'}・{t.filter ? (FILTER_PRESETS.find((p) => p.id === t.filter)?.name ?? '—') : '原色'}</div>
          </div>
        </div>
      ))}
    </div>
    <button
      type="button"
      aria-expanded={all}
      onClick={() => setAll(!all)}
      className="mx-auto mt-4 block rounded-full border border-site-line bg-white px-5 py-2 text-[14px] font-bold text-site-soft hover:text-site-ink"
    >
      {all ? '收合' : `看全部 ${SMART_TEMPLATES.length} 個模板`}
    </button>
    </div>
  );
}

/** 雙語字幕示範 */
function DualMock() {
  return (
    <div className="relative mx-auto aspect-[4/3] max-w-[520px] overflow-hidden rounded-[22px]" role="img" aria-label="示範：中文字幕下方加上英文翻譯">
      <img src={CLIPS[2].src} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
      <div className="absolute inset-x-4 bottom-[10%] text-center font-black text-white [-webkit-text-stroke:5px_var(--color-site-ink)] [paint-order:stroke]">
        <div className="text-[clamp(20px,2.4vw,28px)] leading-snug">你最想了解什麼？</div>
        <div className="mt-1 text-[clamp(13px,1.4vw,17px)] leading-snug">What do you want to know most?</div>
      </div>
      <span className="absolute top-4 left-4 rounded-full bg-site-ink/70 px-2 py-0.5 text-[11px] text-white">示範</span>
    </div>
  );
}

/** 智慧建議示範：剪完之後 AI 主動抓出來的幾個優化提醒，對應編輯器裡真實的提示卡片 */
const SUGGESTIONS: { icon: typeof Activity; title: string; note: string; action: string }[] = [
  { icon: Activity, title: '開場有點靜', note: '前幾秒畫面變化不大，後面有一段動態明顯更強。', action: '換成開場' },
  { icon: Images, title: '有 2 處銜接畫面很像', note: '兩段接起來色調、畫面都很接近，可能看不出有剪接。', action: '跳到接點' },
  { icon: Crop, title: '智能取景', note: '裁成「填滿畫面」時自動抓住畫面重點，不再永遠置中。', action: '套用' },
  { icon: Scale, title: '朗讀音量自動拉齊', note: '多段配音大小不一時，一鍵拉到同一個音量。', action: '套用' },
];

function SuggestMock() {
  return (
    <div className="mx-auto max-w-[520px] divide-y divide-site-line overflow-hidden rounded-[22px] border border-site-line bg-white" role="img" aria-label="示範：AI 剪完後主動抓出來的優化建議">
      {SUGGESTIONS.map((s) => (
        <div key={s.title} className="flex items-start gap-3 p-4">
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-site-red-soft text-site-red">
            <s.icon className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-bold">{s.title}</div>
            <p className="mt-0.5 text-[13px] leading-relaxed text-site-mute">{s.note}</p>
          </div>
          <span className="shrink-0 rounded-full border border-site-line px-2.5 py-1 text-[12px] font-bold text-site-soft">{s.action}</span>
        </div>
      ))}
      <p className="px-4 py-2.5 text-[12px] text-site-mute">示範</p>
    </div>
  );
}

/** 智能混剪示範：多支素材個別分析（講話／動態）→ 接成一支影片的時間軸 */
type MixMode = 'speech' | 'motion';
const MIX_SOURCES: { clip: number; mode: MixMode; seconds: number; desc: string }[] = [
  { clip: 0, mode: 'motion', seconds: 3, desc: '沒有人說話，AI 抓了畫面動態最多的一段' },
  { clip: 1, mode: 'speech', seconds: 3, desc: '偵測到老闆在說話，留下講話的段落，字幕也一起帶出來' },
  { clip: 2, mode: 'motion', seconds: 4, desc: '沒有人說話，抓了翻烤最有畫面感的幾秒' },
];
const MIX_TOTAL = MIX_SOURCES.reduce((n, s) => n + s.seconds, 0);

function MixMock() {
  const reduced = usePrefersReducedMotion();
  const [active, setActive] = useState(0);
  const [playing, setPlaying] = useState(true);
  useEffect(() => {
    if (reduced) setPlaying(false);
  }, [reduced]);
  useEffect(() => {
    if (!playing) return;
    const t = setTimeout(() => setActive((a) => (a + 1) % MIX_SOURCES.length), 2600);
    return () => clearTimeout(t);
  }, [playing, active]);
  const pick = (i: number) => {
    setActive(i);
    setPlaying(false);
  };

  return (
    <div>
      <div className="grid grid-cols-3 gap-3" role="group" aria-label="三支原始素材，點一支看 AI 怎麼挑這一段">
        {MIX_SOURCES.map((s, i) => {
          const c = CLIPS[s.clip];
          const on = i === active;
          return (
            <button
              key={i}
              type="button"
              onClick={() => pick(i)}
              aria-pressed={on}
              className={`relative overflow-hidden rounded-2xl text-left ring-2 transition ${on ? 'ring-site-red' : 'ring-transparent hover:ring-site-line'}`}
            >
              <div className="relative aspect-[3/4]">
                <img src={c.src} alt={c.alt} loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                <div className="absolute inset-0 bg-gradient-to-t from-site-ink/75 via-transparent to-transparent" />
                <span className={`absolute top-2 left-2 flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-bold text-white ${s.mode === 'speech' ? 'bg-site-red' : 'bg-site-ink/75'}`}>
                  {s.mode === 'speech' ? <Mic className="size-3" /> : <Activity className="size-3" />}
                  {s.mode === 'speech' ? '有講話' : '動態最多'}
                </span>
                <span className="absolute inset-x-2 bottom-2 truncate text-[11px] font-bold text-white">素材 {i + 1}</span>
              </div>
            </button>
          );
        })}
      </div>

      <div className="mt-5 rounded-2xl border border-site-line bg-white p-4">
        <p className="min-h-[2.7em] text-[14px] leading-snug font-bold text-site-ink">{MIX_SOURCES[active].desc}</p>
        <div className="mt-3 flex h-6 gap-[3px] overflow-hidden rounded-md" aria-hidden>
          {MIX_SOURCES.map((s, i) => (
            <span
              key={i}
              className={`h-full transition-opacity duration-300 ${i === active ? 'opacity-100' : 'opacity-35'} ${s.mode === 'speech' ? 'bg-site-red' : 'bg-site-ink'}`}
              style={{ flexGrow: s.seconds, flexBasis: 0 }}
            />
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between text-[12px] text-site-mute">
          <span className="num">3 支素材・共 {MIX_TOTAL} 秒</span>
          <span>點上面的縮圖看每一支怎麼挑</span>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-center gap-1">
        <button type="button" onClick={() => setPlaying(!playing)} className="grid size-8 place-items-center rounded-full hover:bg-site-band" aria-label={playing ? '暫停示範' : '繼續播放示範'}>
          {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
        </button>
        <button type="button" onClick={() => (setActive(0), setPlaying(true))} className="grid size-8 place-items-center rounded-full hover:bg-site-band" aria-label="從頭重播示範">
          <RotateCcw className="size-4" />
        </button>
      </div>
    </div>
  );
}

// ---------- 數字帶 ----------

function Numbers() {
  const musicCount = musicLibrary.items.filter((i) => !i.id.startsWith('sfx-')).length;
  const sfxCount = musicLibrary.items.filter((i) => i.id.startsWith('sfx-')).length;
  const items: [string, string][] = [
    [`${SMART_TEMPLATES.length}`, '智能剪輯模板'],
    [`${STICKERS.length}`, '原創手繪貼紙'],
    [`${FILTER_PRESETS.length}`, '濾鏡'],
    [`${TRANSITION_TYPES.length}`, '轉場'],
    [`${musicCount}＋${sfxCount}`, '原創配樂與音效'],
  ];
  return (
    <section className="px-4 py-20 sm:px-8">
      <div className="mx-auto max-w-[1180px]">
        <SectionTitle title="素材都是原創，商用也不用擔心版權" className="mb-10" />
        <dl className="grid grid-cols-2 gap-y-10 sm:grid-cols-3 lg:grid-cols-5">
          {items.map(([n, label]) => (
            <div key={label} className="text-center">
              <dt className="num text-[clamp(44px,5vw,68px)] leading-none font-extrabold tracking-[-0.03em] text-site-red">{n}</dt>
              <dd className="mt-3 text-[15px] font-bold text-site-soft">{label}</dd>
            </div>
          ))}
        </dl>
      </div>
    </section>
  );
}

// ---------- 本機剪輯 ----------

export function LocalFirst() {
  return (
    <section id="local" className="scroll-mt-16 px-4 pb-24 sm:px-8">
      <div className="mx-auto grid max-w-[1180px] items-center gap-10 rounded-[32px] bg-site-band p-8 sm:p-12 lg:grid-cols-2 lg:gap-16">
        <div>
          <h2 className="text-[clamp(28px,3.2vw,42px)] leading-[1.25] font-black text-balance">影片留在你的電腦，不必上傳</h2>
          <p className="mt-5 text-[16px] leading-[1.85] text-site-soft">
            片刻剪趣採本機剪輯。你加入的影片、圖片和音樂只存在這台電腦的瀏覽器裡；剪輯、AI 字幕、翻譯、算圖和匯出，也都在瀏覽器裡完成。剪輯內容、字幕和設定會存到帳戶，只有你自己看得到。
          </p>
          <div className="mt-6 rounded-2xl border border-site-line bg-white p-5">
            <div className="text-[15px] font-black">需要注意</div>
            <p className="mt-1.5 text-[15px] leading-[1.8] text-site-soft">
              換裝置時需重新提供素材：影片檔在原本那台電腦上，打開專案後把同樣的檔案再選一次（依檔名和大小自動配對），就能接著剪。清除瀏覽器資料後也一樣，所以剪完前請保留原始影片。
            </p>
          </div>
        </div>
        <ul className="grid gap-4" aria-label="本機剪輯的運作方式">
          {[
            { icon: <Laptop className="size-5" />, t: '素材存在這台電腦', d: '影片、圖片、音樂存在瀏覽器裡，不會傳到伺服器。' },
            { icon: <FolderOpen className="size-5" />, t: '專案存在帳戶', d: '剪輯內容、字幕、設定會同步，換電腦登入結構都還在。' },
            { icon: <HardDrive className="size-5" />, t: '換裝置時重新提供素材', d: '選回原本的影片檔，自動配對就能接著剪。' },
            { icon: <ShieldCheck className="size-5" />, t: '原始影片不會被改動', d: '剪輯只是記錄哪一段、怎麼處理，匯出才產生新檔案；每一步都能復原。' },
            { icon: <Download className="size-5" />, t: '資料可以帶走', d: '在帳戶頁可以下載自己的所有資料，匯出的成品也能存在自己的電腦。' },
          ].map((x) => (
            <li key={x.t} className="flex gap-4 rounded-2xl bg-white p-5">
              <span className="grid size-11 shrink-0 place-items-center rounded-full bg-site-red-soft text-site-red">{x.icon}</span>
              <span>
                <span className="block text-[16px] font-black">{x.t}</span>
                <span className="mt-1 block text-[14px] leading-relaxed text-site-soft">{x.d}</span>
              </span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}

// ---------- 三步驟 ----------

function Steps() {
  const steps = [
    { n: '1', t: '把影片拖進來', d: '直接拖進瀏覽器，不用安裝軟體、不用上傳。選「自動剪輯」，空拍和字幕會先處理好。' },
    { n: '2', t: '挑版本、微調', d: '在剪輯前、剪輯後之間選一個，再用時間軸、文字剪輯或模板調整到滿意。' },
    { n: '3', t: '匯出就能發佈', d: '逐格匯出 MP4，畫面和預覽一致，直接上傳 Reels、TikTok、Shorts。' },
  ];
  return (
    <section className="bg-site-band px-4 py-24 sm:px-8">
      <SectionTitle title="三個步驟，剪好一支" />
      <ol className="mx-auto grid max-w-[1180px] gap-6 md:grid-cols-3">
        {steps.map((s) => (
          <li key={s.n} className="rounded-[24px] bg-white p-7">
            <span className="num grid size-11 place-items-center rounded-full bg-site-ink text-[18px] font-extrabold text-white">{s.n}</span>
            <h3 className="mt-5 text-[21px] font-black">{s.t}</h3>
            <p className="mt-2 text-[15px] leading-[1.8] text-site-soft">{s.d}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

// ---------- 全部功能 ----------

export function FeatureList() {
  return (
    <section id="features" className="scroll-mt-16 px-4 py-24 sm:px-8">
      <SectionTitle title="剪一支短影音會用到的，都在這裡" sub="標了「專業版」的需要專業版，其餘免費就能用。" />
      <div className="mx-auto grid max-w-[1180px] gap-6 md:grid-cols-2 lg:grid-cols-3">
        {GROUPS.map((g) => (
          <div key={g.title} className="rounded-[24px] border border-site-line p-6">
            <h3 className="flex items-baseline justify-between text-[20px] font-black">
              {g.title}
              <span className="num text-[13px] font-semibold text-site-mute">{g.items.length} 項</span>
            </h3>
            <ul className="mt-3 divide-y divide-site-line">
              {g.items.map((it) => (
                <li key={it.name} className="py-2.5">
                  <div className="flex items-baseline justify-between gap-3 text-[15px] leading-snug">
                    <span>
                      {it.name}
                      {it.pro && <ProBadge />}
                    </span>
                    {it.qty && <span className="num shrink-0 text-[14px] font-bold">{it.qty}</span>}
                  </div>
                  {it.note && <p className="mt-1 text-[13px] leading-relaxed text-site-mute">{it.note}</p>}
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </section>
  );
}

// ---------- 適合誰（示範） ----------

function ForWho() {
  return (
    <section className="px-4 pb-24 sm:px-8">
      <SectionTitle title="四種常見的剪法" sub="不同類型的影片，在片刻剪趣裡各有順手的做法。以下是示範。" />
      <div className="mx-auto grid max-w-[1180px] gap-6 sm:grid-cols-2 lg:grid-cols-4">
        {ORDERS.map((o) => (
          <article key={o.title} className="flex flex-col rounded-[24px] bg-site-band p-6">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-[19px] font-black">{o.title}</h3>
              <span className="text-[12px] text-site-mute">示範</span>
            </div>
            <p className="mt-1 text-[14px] text-site-soft">{o.who}</p>
            <ul className="mt-5 flex-1 space-y-2 text-[14px] leading-snug">
              {o.lines.map(([name, qty]) => (
                <li key={name} className="flex items-baseline justify-between gap-3">
                  <span>{name}</span>
                  <span className="num shrink-0 font-bold">{qty}</span>
                </li>
              ))}
            </ul>
            <div className="mt-6 flex items-baseline justify-between rounded-2xl bg-white px-4 py-3">
              <span className="text-[14px] font-bold">成品長度</span>
              <span className="num text-[26px] leading-none font-extrabold text-site-red">{o.total}</span>
            </div>
            <Link
              to="/register"
              onClick={() => rememberIntentTemplate(o.template)}
              className="mt-3 inline-flex items-center justify-center gap-1.5 rounded-full border border-site-line bg-white px-4 py-2.5 text-[14px] font-bold hover:border-site-ink"
            >
              用這個類型開始剪 <ArrowRight className="size-4" />
            </Link>
          </article>
        ))}
      </div>
    </section>
  );
}

// ---------- 常見問題 ----------

function Faq() {
  return (
    <section id="faq" className="scroll-mt-16 px-4 py-24 sm:px-8">
      <SectionTitle title="常見問題" />
      <div className="mx-auto max-w-[860px] space-y-3">
        {faqs.map(([q, a]) => (
          <details key={q} className="group rounded-2xl border border-site-line bg-white px-5 open:shadow-site">
            <summary className="flex cursor-pointer list-none items-center gap-4 py-5 text-[17px] font-bold [&::-webkit-details-marker]:hidden">
              <span className="flex-1">{q}</span>
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-site-band transition-transform group-open:rotate-45">
                <Plus className="size-4" aria-hidden />
              </span>
            </summary>
            <p className="pr-12 pb-6 text-[15px] leading-[1.85] text-site-soft">{a}</p>
          </details>
        ))}
      </div>
      <p className="mt-8 text-center">
        <Link to="/faq" className="text-[15px] font-bold text-site-red underline-offset-4 hover:underline">
          看完整的常見問題
        </Link>
      </p>
    </section>
  );
}

// ---------- 收尾 ----------

function Closing() {
  return (
    <section className="px-4 pb-24 sm:px-8">
      <div className="mx-auto max-w-[1180px] rounded-[32px] bg-site-red px-8 py-16 text-center text-white sm:px-16">
        <h2 className="text-[clamp(32px,4.4vw,60px)] leading-[1.15] font-black text-balance">今天就剪出第一支短影音</h2>
        <p className="mx-auto mt-4 max-w-[32em] text-[18px] text-white/90">免費註冊，立即享有 7 天專業版，不需信用卡。</p>
        <Link to="/register" className={mkButton('white', 'lg', 'mt-9')}>
          免費開始剪輯 <ArrowRight className="size-5" />
        </Link>
      </div>
    </section>
  );
}

// ---------- 示範資料 ----------

const photo = (id: string) => `https://images.unsplash.com/photo-${id}?w=540&h=960&fit=crop&q=70&auto=format`;
const CLIPS = [
  { src: photo('1665898362159-616b0ade1044'), alt: '掛著手寫招牌的甜不辣小攤', caption: '今天來吃這攤甜不辣' },
  { src: photo('1583560266880-bdd37ea65fe0'), alt: '老闆在蒸籠旁準備食材', caption: '老闆一早就在備料' },
  { src: photo('1593960548354-62d1b5c9d542'), alt: '攤販在烤架上翻烤香腸', caption: '香腸烤到滋滋作響！' },
];

type Effect = 'cut' | 'filler' | 'retake' | 'subs' | 'punch' | 'zoom' | 'trans' | 'anim' | 'sticker';
const LINES: { id: Effect; label: string; qty: string; amount?: string; clip: number }[] = [
  { id: 'cut', label: '剪掉空拍', qty: '4 段', amount: '−11.6 秒', clip: 0 },
  { id: 'filler', label: '剪掉「嗯、啊」', qty: '2 處', amount: '−1.4 秒', clip: 1 },
  { id: 'retake', label: '剪掉整句重講', qty: '1 處', amount: '只留後面那次', clip: 0 },
  { id: 'subs', label: '自動字幕', qty: '6 句', clip: 1 },
  { id: 'zoom', label: '慢慢放大運鏡', qty: '2 段', clip: 0 },
  { id: 'trans', label: '轉場', qty: '2 個', clip: 1 },
  { id: 'punch', label: '重點特寫推近', qty: '2 個', clip: 2 },
  { id: 'anim', label: '字幕動畫', qty: '6 句', clip: 2 },
  { id: 'sticker', label: '貼紙', qty: '1 個', clip: 2 },
];

// 時間軸示意：原始 42 秒，斜線段落是會被剪掉的空拍與「嗯、啊」
const SEGMENTS: { len: number; cut?: 'silence' | 'filler' }[] = [
  { len: 3.2, cut: 'silence' },
  { len: 7.4 },
  { len: 2.6, cut: 'silence' },
  { len: 5.1 },
  { len: 0.7, cut: 'filler' },
  { len: 6.3 },
  { len: 3.4, cut: 'silence' },
  { len: 4.4 },
  { len: 0.7, cut: 'filler' },
  { len: 5.8 },
  { len: 2.4, cut: 'silence' },
];

const STEP_MS = 2600;

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return reduced;
}

const TRACK_TITLE = new Map(musicLibrary.items.map((t) => [t.id, t.title]));
const INTENSITY_LABEL = { light: '輕微', normal: '標準', strong: '強烈' } as const;



type Item = { name: string; qty?: string; pro?: boolean; note?: string };
const GROUPS: { title: string; items: Item[] }[] = [
  {
    title: '剪輯',
    items: [
      { name: '多軌時間軸：字幕、貼紙、疊加、主軌、音訊', qty: '5 軌' },
      { name: '分割、修剪、拖曳排序' },
      { name: '換順序時字幕和疊加跟著走', note: '調換主軌片段順序，掛在片段上的字幕、貼紙、疊加一起搬。' },
      { name: '複製、貼上、重複片段', note: '快捷鍵 ⌘/Ctrl+C、V、D；插入影片時，後面的字幕和聲音自動順延。' },
      { name: '濾鏡微調與選擇性貼上', note: '曝光、亮部、陰影、色調、留色，複製調色後選要貼哪幾項，新素材可自動套用專案濾鏡。' },
      { name: '複製、貼上屬性', note: '右鍵「複製屬性」，選其他片段後「貼上屬性」，濾鏡、美肌、去背、遮罩、動畫一次套上。' },
      { name: '定格與擷取畫面', note: '把某一格停住幾秒，或存成 PNG 圖片。' },
      { name: '聲音分離到音訊軌', note: '影片原聲拆成獨立片段，可單獨移動、淡出、清理。' },
      { name: '畫面水平、垂直翻轉' },
      { name: '畫面特效', note: '震動、閃光、復古錄影帶、故障、老電影、鏡頭光斑、萬花筒、雙色調等 15 種。' },
      { name: '我的模板', note: '把字幕樣式、圖卡、貼紙、配樂等存起來，下一支一鍵套用；可只套勾選的項目、改名釘選、匯出匯入帶去別的裝置。' },
      { name: '變聲效果', note: '花栗鼠、低沉、機器人、電話、回音，還有小房間、大廳兩種空間混響。' },
      { name: '只匯出聲音、匯出 GIF', note: 'M4A 音檔，或最多 10 秒的 GIF。' },
      { name: '右鍵選單、剪接點跳轉', note: '右鍵直接操作片段，↑／↓ 在剪接點之間跳。' },
      { name: '圖形圈重點', note: '箭頭、圓圈、方框、色塊、底線、星形、愛心、三角形，可填滿、漸層、陰影。' },
      { name: '物體追蹤', note: '貼紙、圖形自動跟著畫面裡的物體移動，在你的電腦裡算。' },
      { name: '匯入自己的字型', note: '字型只存在你的瀏覽器；請使用有授權的字型。' },
      { name: '進場、出場、循環動畫', note: '影片、貼紙、字幕都能設定。' },
      { name: '畫面裁切', note: '比例按鈕或四邊滑桿。' },
      { name: '倒放', note: '影片片段倒過來播，一次最多 30 秒，可以取消。' },
      { name: '曲線變速', note: '先慢後快、中間慢動作等 4 種，分段變化，字幕自動跟著對齊；也能拖曳自己畫曲線。' },
      { name: '縮時', note: '一鍵 4／8／16 倍快轉並靜音，可還原。' },
      { name: '章節時間戳', note: '標記點勾成章節，一鍵複製貼到 YouTube 說明欄。' },
      { name: '替換素材', note: '一鍵換成素材庫的另一段，裁切、濾鏡、特效、轉場都保留。' },
      { name: '素材庫多選', note: 'Shift 選一段、Ctrl／⌘ 加減、全選，一次加入時間軸或刪除。' },
      { name: '素材庫搜尋與標籤', note: '名稱、標籤搜尋，依類型篩選，或只看沒用到的素材。' },
      { name: '拖放與貼上素材', note: '素材庫或桌面直接拖到軌道，多選一起放、插在播放頭，或 Ctrl／⌘+V 貼圖片。' },
      { name: '配樂放對位置、音量剛好', note: '鋪滿影片、不夠長就重複、依響度設音量，換一首不用重調，還能依節奏和長度挑歌。' },
      { name: '智能混剪放進照片與微調', pro: true, note: '影片和照片一起混，插在播放頭或取代時間軸，逐支微調起點與長度，每支還能單獨設轉場、速度與聲音，配樂不夠長會循環。' },
      { name: '智能剪輯自己決定', pro: true, note: '勾選要套用的項目、先看要剪的段落再決定，精彩片段可選長度、轉直式。' },
      { name: '素材檔案管理', note: '重複檔案提醒、音訊波形試聽、移除前提醒，沒在用的檔案可以刪掉釋放空間。' },
      { name: '素材預覽', note: '加進時間軸前先看一遍，標好入點出點再插入。' },
      { name: '素材整理', note: '點兩下改名、星號收藏置頂、資料夾分組，可依時間、名稱、長度、使用次數排序。' },
      { name: '素材資訊與用在哪裡', note: '解析度、幀率、檔案大小，列出時間軸用到幾處，點一下跳到那個位置。' },
      { name: '重複素材提醒與一鍵清理', note: '上傳到同一個檔案會提醒沿用；一鍵清掉沒用到的素材，可全部復原。' },
      { name: '內建背景與特效素材', note: '紙紋、底片顆粒、光斑、漏光、膠卷雜訊、倒數，程式畫出來，沒有版權。' },
      { name: '長影片自動分段', note: '找出畫面變化的地方，把長影片切成片段列在素材庫。' },
      { name: '大縮圖與滑過預覽', note: '列表、大縮圖切換，滑鼠在影片上左右移動就能快速預覽。' },
      { name: '整個資料夾匯入與智慧分組', note: '把資料夾拖進來自動建資料夾；也能依類型、方向、加入日期、來源自動分組。' },
      { name: '批次改名、顏色標籤與備註', note: '多選後一次加前綴、流水號或取代文字；素材可標顏色、寫備註，搜尋得到。' },
      { name: '依方向與解析度篩選', note: '直式、橫式、正方形，4K、1080p、低解析度，一下找出不合畫幅的素材。' },
      { name: '全部替換素材', note: '時間軸上用到某個素材的所有片段一次換成另一個，裁切與效果保留。' },
      { name: '擷取畫面與更換縮圖', note: '把目前畫面存成圖片素材；影片縮圖可以自己挑那一格。' },
      { name: '另存原檔與我的常用', note: '素材可下載回電腦；Logo、片頭、音效加入「我的常用」，每個專案都能直接用。' },
      { name: '錄螢幕、錄鏡頭', note: '瀏覽器直接錄，檔案只存在你的電腦。' },
      { name: '關鍵影格', note: '位置、大小（寬高可分開拉伸）、角度、不透明度隨時間變化，可選平順、彈性、先快後慢等變化方式。' },
      { name: '防手震', note: '手持抖動壓平，弱中強三段，分析在你的電腦裡進行。' },
      { name: '人物去背', note: '不需要綠幕，AI 在你的瀏覽器裡處理，影片不會傳出去；頭髮邊緣較粗。' },
      { name: '去背邊緣修飾', note: '用畫筆保留或擦掉人物邊緣，可逐筆復原。' },
      { name: '人像背景虛化', note: '去背後把原本背景模糊掉，像相機人像模式。' },
      { name: '綠幕摳像', note: '適合單色布幕前拍的素材。' },
      { name: '片段遮罩', note: '圓形、矩形、漸層，可羽化、反向。' },
      { name: '動態遮罩', note: '遮罩從起點平順移到終點，做聚光燈、揭示效果。' },
      { name: '混合模式', note: '濾色、正片疊底、覆蓋等 8 種，光暈和紋理素材融進畫面。' },
      { name: '變速：影片與音訊片段都能調整', qty: '0.5～3 倍', note: '快轉或慢動作時聲音保持原本音高，預覽和匯出一致。' },
      { name: '畫面比例 9:16、16:9、1:1', qty: '3 種' },
      { name: '疊加軌：影片多層堆疊、子母畫面', qty: '不限層' },
      { name: '畫面縮放、位置、旋轉，九宮格對齊' },
      { name: '滑鼠框選，一次批次編輯' },
      { name: '複合片段', note: '相鄰的主軌片段綁成一組，整組移動、變速、套濾鏡，隨時解散。' },
      { name: '入點／出點範圍', note: '標出一段範圍，可循環播放、一鍵剪掉，或只匯出這一段。' },
      { name: '匯入動態 GIF', note: '在你的電腦裡轉成影片再加入；透明處會變黑色。' },
      { name: '鎖定軌道，避免誤改剪好的部分' },
      { name: '時間軸標記', note: '按 M 在播放頭標出重點位置，方便之後對齊、跳轉，不需要時點一下刪除。' },
      { name: '預覽參考線：短影音安全框、垂直與水平中線' },
      { name: '預覽畫質高／中／低', note: '電腦比較慢時調低，拖曳更順；匯出不受影響。' },
      { name: '時間軸縮放到全部、隱藏軌道', note: '一鍵看到整支影片；字幕、貼紙、疊加軌可以隱藏。' },
      { name: '直方圖與亮度波形', note: '調色時看過曝、死黑和偏色，不影響匯出。' },
      { name: '自訂快捷鍵', note: '播放、分割、標記、入點出點等常用按鍵可以自己改，衝突會提醒。' },
      { name: '變調、聲像、音訊倒放', note: '音高 ±12 半音不改速度，聲音可偏左右或由左滑到右，音效能倒放。' },
      { name: '配樂自動延長與音效一鍵配', note: '配樂接到影片結尾並對齊拍點；轉場與貼紙自動配音效。' },
      { name: '整體響度與混音場景', note: '一鍵調到 −14 LUFS；口播、MV、Vlog 三種混音預設。' },
      { name: '音效收藏、波形放大、剪接點淡化', note: '常用音效加星號，波形放大找停頓，消除切點啪聲。' },
      { name: '花字庫', note: '用你的文字真實預覽、分類收藏、自動縮字、花字清單批次管理。' },
      { name: '圖卡', note: '先填內容與配色再加、金句／步驟／價格新款式、步驟一排、圖卡清單與我的圖卡。' },
      { name: '字幕樣式', note: '真實比例預覽、套到現有字幕、只套顏色或位置、我的樣式與一致性檢查。' },
      { name: '校正字典', note: '表格編輯、整詞與大小寫比對、校正前預覽、全域字典與 CSV 匯出入、從你的修改學習。' },
      { name: '字幕工具', note: '指定範圍、套用前預覽改前改後、清贅字、自動換行、範本可匯出入。' },
      { name: '字幕清單', note: '逐句播放、複製、刪除、併句，依問題或校對狀態篩選，並顯示校對進度。' },
      { name: '音訊工具', note: '歌曲結構可編輯重組、多首串接自訂順序與交疊、環境音鋪在指定範圍，還有一鍵音訊健康檢查找爆音與無聲。' },
      { name: '混音場景與響度檢查', note: '套用場景前先看每組音量怎麼變，可存自己的場景、只聽某一組、提醒靜音；量出人聲比配樂大聲幾 dB 和整體響度，一鍵調到目標。' },
      { name: '我的音樂', note: '上傳自己的音樂，能搜尋、改名加備註、只用一段（例如從副歌開始）、看響度與用在哪，刪除前會提醒。' },
      { name: '一鍵配音效', note: '轉場、貼紙、字幕、重點特寫都能配，講話時自動小聲，配完可逐個換、釘住或刪除，重配不會洗掉你調過的。' },
      { name: '色塊與黑場', note: '純色或漸層的空白片段，當停頓、片頭底色或標題卡。' },
      { name: '疊加外框', note: '畫中畫可以加圓角、邊框與陰影。' },
      { name: '字幕部分文字變色、加粗', note: '選幾個字就能單獨強調。' },
      { name: '音訊淡變曲線', note: '淡入淡出可選直線、平滑、緩入、緩出。' },
      { name: '自動剪輯可調強度、風格與目標長度', note: '保守／標準／積極、五種風格，或直接剪到 30／60／90 秒；三個方案並排比較，被剪掉的段落可逐段還原。' },
      { name: '平台預設、預告開頭、自動章節', note: '抖音、Reels、Shorts 一鍵帶入比例與長度；自動挑最抓人的一句當預告；依話題換行自動加章節標記；超過平台建議長度可一鍵縮短，還能移除口頭禪。' },
      { name: '畫面太平的段落、橫轉直', note: '找出畫面長時間沒變的地方並建議運鏡；整個專案一鍵橫轉直或直轉橫。' },
      { name: '敏感詞消音、貼文文案', note: '髒話、電話、Email 一鍵消音並遮字幕；依字幕產生標題、描述與 hashtag。' },
      { name: '節奏報告、色彩統一、換人特寫', note: '看哪裡太拖太碎；不同手機拍的片段亮度色溫拉齊；兩人對話換人時交替特寫。' },
      { name: '自動剪輯記住偏好、批次套用', note: '記住上次的設定，不想剪的類別以後不剪；一次丟多支影片照同一組設定自動剪好。' },
      { name: '配樂縮短貼合、歌曲結構、節拍校正', note: '小節邊界縮短配樂；分出前奏主歌副歌；節拍抓錯可手動校正，剪接點一鍵對拍。' },
      { name: '前奏尾奏起伏、多首串接、環境音', note: '音樂自動在片頭片尾拉大；多首依速度串接；合成雨聲、風聲、咖啡廳與房間底噪。' },
      { name: '外接錄音對時、爆音風聲修復、依畫面推薦配樂', note: '外接麥克風錄音自動對上影片；修爆音與風切聲；依剪接與畫面速度推薦配樂。' },
      { name: '方向鍵微調、對齊與等距', note: 'Alt＋方向鍵微調位置；多選項目一鍵對齊開頭、結尾或等距排列；吸附可以關。' },
      { name: '標記顏色與備註、時間碼顯示', note: '標記分顏色、寫備註；時間可切換成時:分:秒:格。' },
      { name: '跨專案複製貼上', note: '同一台電腦的專案之間搬片段，素材一起帶過去。' },
      { name: '復原／重做，自動儲存專案' },
      { name: '版本歷史', note: '匯出前、AI 剪輯前、每 10 分鐘自動存一份，可手動存並還原。' },
    ],
  },
  {
    title: '字幕與文字',
    items: [
      { name: '字幕樣式範本', qty: '9 款' },
      { name: '字型、大小、顏色、描邊、底色、陰影' },
      { name: '選色器：色碼、滴管取色、透明度、我的顏色' },
      { name: '直接在預覽畫面拖曳字幕位置' },
      { name: '進場動畫：淡入、彈出、上滑、打字機、卡拉 OK 逐字亮起', qty: '5 種' },
      { name: '一句的樣式套用到全部字幕' },
      { name: '畫面背景', note: '影片沒佔滿畫面時，預設把同一畫面模糊放大；也能改成純色、漸層或圓點，並一次縮小影片留出放標題的空間。' },
      { name: '圖片或影片當背景', note: '素材庫的圖片或影片鋪滿背景，影片循環播放、可調變暗。' },
      { name: '圖卡範本', qty: '5 種', note: '標題橫幅、段落標籤、下方名牌、帳號浮水印、結尾卡，點一下加到影片，改成自己的文字就能用；不會出現在字幕檔裡。' },
      { name: '花字庫', note: '選一句字幕，從花字庫挑一款現成花字樣式直接套用，不用自己調字型顏色和特效。' },
      { name: '多語辨識、校對模式', note: '自動字幕可選中英日韓或自動偵測，先預覽再套用；字幕可設出場動畫、避開人臉，並能逐句循環校對。' },
      { name: 'AI 自動字幕', pro: true, note: '聽寫語音產生繁體中文字幕，辨識在你的瀏覽器裡執行，影片不會傳到外部服務。' },
      { name: '貼上講稿自動對時', pro: true, note: '字幕文字照你的講稿，時間對準實際說話；可匯入檔案，對得不好的句子會列出來。' },
      { name: '文字剪輯：重複整句與變速', note: '一鍵選出重講的整句、英文口頭禪，選取後可預覽剪完的字幕、複製剪掉清單、只改選取段落的速度，剪掉紀錄可全部救回。' },
      { name: '自動貼貼紙', note: '說到關鍵字自動貼、自訂規則、自動避開字幕與平台按鈕、版面即時檢查、整批一鍵還原。' },
      { name: '我的貼紙', note: '上傳 logo 自動裁邊、加白邊、轉圓角；資料夾與搜尋、組合縮圖、備份到另一台電腦，全程在本機。' },
      { name: '節拍與波形', note: '節拍特效輪播、7 種音樂波形、7 種進度條與倒數（含倒數大字）、加入前選配色位置、專案清單提醒。' },
      { name: '畫面特效', note: '25 種畫面特效、預覽用你的畫面、整支影片或每句字幕開頭一次放好、特效組合、頻閃安全提醒。' },
      { name: '圖形', note: '16 種圖形、真實預覽、加入前選大小時長位置配色與漸層、橫排直排環狀一次放多個、我的圖形樣式、批次換形狀。' },
      { name: '裝飾貼紙', note: '23 款裝飾、撒滿畫面、加入前選大小時長位置與顏色、一次加一排、用量提醒與批次換款。' },
      { name: '指示貼紙', note: '20 款箭頭與圈選、點畫面自動指向、加入前選大小時長位置與顏色、一次加一排、用量提醒與批次換款。' },
      { name: '標籤貼紙', note: '25 款原創標籤、自訂文字標籤、加入前選大小時長位置與顏色、一次加一排、用量提醒與批次換款。' },
      { name: '表情貼紙', note: '24 款原創表情、加入前選大小時長位置與臉色、一次加一排、用量提醒與批次換款。' },
      { name: '文字剪輯再進階', note: '停頓清單逐個試聽、剪接點試聽、反選與快速選取、多詞搜尋、說話者標記、匯出逐字稿。' },
      { name: '文字剪輯進階', note: '選取或縮短長停頓、口頭禪與結巴、搜尋全選、只留選取的、預覽剪完結果，接縫自動補淡化。' },
      { name: '貼紙進階：翻轉、換色、對齊、GIF', note: '貼紙可翻轉、換色、加陰影與白邊、調疊放順序，上傳的 GIF 動圖逐格播放，多選能對齊、等距、對齊字幕時間。' },
      { name: '貼紙自己會對時', note: '說到「好吃」就貼上、跟著拍子閃一下；也能放自己的 logo，滑過就先看特效長什麼樣。' },
      { name: '選色：自訂色帶與色彩分布', note: '吸色建立自訂色帶、調影響範圍、看畫面色彩分布並給建議。' },
      { name: '曲線直方圖與吸色', note: '曲線背景看得到畫面明暗分布，可吸色取點、輸入精確數值、存我的曲線。' },
      { name: '調整隨時間變化與局部調整', note: '滑桿加關鍵影格、漸層範圍局部調整、直方圖拖黑白點、全部片段一次自動建議。' },
      { name: '調整進階', note: '白點黑點、去霧、自然飽和度、清晰度，即時直方圖、自動調整建議、預設組合、整體強度一鍵縮放。' },
      { name: '濾鏡疊層與自動分段', note: '質感強度單獨調、疊第二層濾鏡、A/B 對比、過強檢查、整支風格統一、依畫面自動分段換濾鏡。' },
      { name: '濾鏡滑過就試看', note: '白牆偏黃點一下就修正、調色時保留膚色；整組色調存起來下支影片用，也能匯出成 .cube。' },
      { name: '美肌只修該修的地方', note: '只處理人像、背景不跟著糊；痘痘點一下就修掉，臉動了也跟得上；看得到哪裡被處理。' },
      { name: '美肌進階：自動找痘痘、臉部範圍、強度曲線', note: '自動找出痘痘讓你勾選，只處理臉附近，美肌強度可以隨時間變化，複製時可只貼選到的項目。' },
      { name: '冷氣聲取樣就能扣掉', note: '取一小段雜音當樣本扣掉整段的底噪，再加消哼聲、嘶聲；一鍵健檢全部聲音，改聽原聲比較。' },
      { name: '逐字稿就是剪輯台', note: '改錯字、拖曳換順序、剪錯單段救回；選幾個字就能消音、推近或另存成短片。' },
      { name: '文字剪輯', note: '在逐字稿上刪掉字或句子，影片就同步剪掉那一段；剪之前可以先「試聽」選取的段落，面板頂端也會顯示這次剪掉了多少秒。' },
      { name: '重講段落提示', note: '用語音辨識產生字幕（專業版）時，會列出可能重講的段落和「再一次」「重來」這類指導語，試聽確認後再剪，不會自動剪掉。' },
      { name: '雙語字幕', pro: true, note: '一鍵把字幕翻成英文，顯示在原文下方，匯出 SRT／VTT 也一併帶上；改了中文會提醒翻譯過期。' },
      { name: 'AI 辨識進度保留與工作紀錄', pro: true, note: '辨識到一半中斷不用從頭來，多語言翻譯互不覆蓋，AI 剪輯可逐類取消、隨時還原。' },
      { name: '匯出 ASS 與逐字稿', note: 'ASS 保留字型、顏色、位置；逐字稿純文字可含時間。' },
      { name: '字幕對時快捷鍵', note: '按 [ ] 把字幕開始、結束設在播放頭；J／K／L 控制播放，按 ? 看全部快捷鍵。' },
      { name: '字幕工具箱', note: '簡繁轉換、平台安全區、說話者配色、斷句重排、逐字微調、疑點檢查，都在這台電腦上處理。' },
      { name: '字幕品質檢查', note: '抓出讀不完、重疊、太短、太長、字級太大畫面放不下的字幕，一鍵修正。' },
      { name: '字幕關鍵字自動變色', note: '數字、「最」「超」「限時」等重點字詞自動上色，不用自己挑字。' },
    ],
  },
  {
    title: '聲音與配音',
    items: [
      { name: '原創無版權配樂', qty: '50 首', note: '試聽可跳到副歌、A/B 比較，標出會重複或截斷，加入前可調音量與淡入淡出。' },
      { name: '原創音效', qty: '50 個' },
      { name: '上傳自己的音樂，自動配合影片長度' },
      { name: '音量、淡入淡出；轉場時聲音交叉淡化', note: '時間軸上直接拖圓點就能調淡入淡出。' },
      { name: '音量關鍵影格', note: '在曲線上畫出配樂何時壓低、何時拉回。' },
      { name: '等化器', note: '低音、中音、高音各調 ±12 dB，影片原聲和音訊片段都能用。' },
      { name: '人聲壓縮', note: '把忽大忽小的聲音壓得比較平均。' },
      { name: '節拍標記（卡點）', note: '音樂片段標出每一拍，拖曳裁剪時靠近拍點會吸附上去；節奏明顯的音樂比較準；可依拍點一鍵分割。' },
      { name: '配樂自動閃避人聲', note: '有人說話時配樂自動變小聲，講完再回到原本音量；可以關閉或調整壓低的程度。' },
      { name: '去掉背景音樂', note: 'AI 把影片裡的人聲分離出來，在你的瀏覽器裡執行，可隨時切回原聲。一次最多 3 分鐘，第一次要下載約 181 MB 的模型。' },
      { name: '一鍵人聲清理', note: '朗讀、錄音或上傳的人聲：降噪、壓低齒音、音量拉到一致，不滿意可以還原。' },
      { name: '朗讀音量自動拉齊', note: '多段配音或錄音大小不一致時，一鍵拉到同一個音量。' },
      { name: '字幕配音', pro: true, note: '重按只念改過的句子、分角色聲音、配音對時與重疊檢查，生成中可取消。' },
      { name: '配音不用重等', note: '念過的句子會記住，只重念改過的那一句；旁白時原聲自動變小，人聲可單獨匯出。' },
      { name: '口白工具', note: '一鍵美化、換氣與爆音處理、分句重錄；朗讀稿可換聲音、控制停頓與語速，數字自動念成中文。' },
      { name: '文字朗讀：台灣腔 AI 人聲與系統語音', pro: true, note: '配音會依句子自動加上對齊的字幕。' },
      { name: '配音響度統一與避開口白', note: '多個聲音混用也不忽大忽小，新配音自動避開已有的人聲，單句音量與逐句換聲音。' },
      { name: '錄一段約 10 秒，建立自己的 AI 聲音', pro: true },
      { name: '錄音上字幕', pro: true, note: '邊看畫面邊錄口白：倒數 3 秒、暫停續錄、一鍵重錄，有音量表和爆音提醒；可選降噪，並辨識成對齊時間的字幕。' },
      { name: '錄音提詞機', pro: true, note: '貼上講稿或帶入字幕，錄音時放大顯示並自動捲動，速度三段可調。' },
    ],
  },
  {
    title: '畫面效果',
    items: [
      { name: '原創手繪貼紙', qty: '60 款' },
      { name: '貼紙動畫', qty: '6 種' },
      { name: '濾鏡，可調強度', qty: '40 種' },
      { name: '匯入調色檔（LUT）', note: '.cube 格式，只存在你的電腦。' },
      { name: '色彩曲線', note: '亮度、紅、綠、藍四條曲線精準調色，預覽和匯出一致。' },
      { name: '分割畫面版型', note: '對分、三等分、四宮格、子母畫面一鍵排好，每格自動裁切填滿。' },
      { name: '亮度、對比、飽和度、色溫、暗角、顆粒微調' },
      { name: '銳化', note: '讓偏糊的畫面邊緣更清楚（一般銳化，不是 AI 放大）。' },
      { name: '選色調整', note: '只調紅、橘、黃、綠、青、藍、紫、洋紅其中一色的色相、飽和度、明度。' },
      { name: '三向色輪', note: '陰影、中間調、亮部各推一個顏色，調電影感色調。' },
      { name: '自動調色與色彩匹配', note: '一鍵拉開對比、修偏色，或把色調對到另一個片段。' },
      { name: '濾鏡強度變化', note: '濾鏡強度隨時間變濃或變淡。' },
      { name: '音樂波形', note: '跟著音樂跳動的長條，三種樣式，預覽和匯出一致。' },
      { name: '進度條與倒數計時', note: '隨影片走滿的進度條，或慢慢縮短的倒數圈。' },
      { name: '轉場', qty: '28 種', note: '分類收藏、批次混搭、跟節拍、片頭片尾淡化；字幕和音訊跟著畫面走。' },
      { name: '轉場總覽與我的轉場', note: '一眼看出哪個接點被縮短、哪兩個重複，存下常用的轉場組合，全部對拍、全部加音效。' },
      { name: '片段動態：慢慢放大、縮小、特寫推近、震動', qty: '4 種' },
      { name: '美肌：磨皮、美白、紅潤', note: '4 種預設，可個別微調；主軌和疊加片段都能用。' },
      { name: 'AI 降噪', note: '在你的瀏覽器裡分辨人聲和雜音，講話時的雜音也清得掉，不上傳、可拿掉。' },
      { name: '降噪：人聲更接近錄音室效果', note: '濾低頻悶響、講話停頓時壓低背景雜訊、人聲增豔，強度可調。' },
      { name: '降噪進階：分段掃描、去回音、強度曲線', note: '找出雜音特別大的地方只在那裡降噪，壓掉殘響與低頻隆隆聲，雜音樣本存起來重複用。' },
      { name: '智能取景', note: '裁成「填滿畫面」時自動抓住畫面重點，不再永遠置中。' },
    ],
  },
  {
    title: 'AI 自動處理',
    items: [
      { name: '一鍵自動剪輯', pro: true, note: '不用選模板：剪空拍和幾乎一樣的整句重講、辨識字幕，依內容挑模板，花字、配樂、音效一次配好，可一鍵復原。' },
      { name: '智能混剪', pro: true, note: '一次選多支素材，先規劃再套用：依拍攝時間排序、設目標長度、避開模糊太暗與重複、分日加日期卡、對拍配樂，每支可預覽、換一段、排除。' },
      { name: '智能剪輯', qty: `${SMART_TEMPLATES.length} 個模板`, pro: true, note: '一鍵剪空拍、上字幕、花字、配樂、音效和濾鏡。' },
      { name: '上傳後自動剪輯', pro: true, note: '剪掉沒人說話的空拍和幾乎一樣的整句重講，自動上字幕，讓你選剪輯前或剪輯後的版本。' },
      { name: 'AI 自動剪輯', pro: true, note: '依聲音起伏和字幕內容，加上特寫、運鏡、轉場、字幕動畫和貼紙；要剪的空拍可以逐段取消。' },
      { name: '智能口播：剪掉停頓與「嗯、啊」', pro: true, note: '分析後列出每一段，可逐段勾選、試聽剪掉後的接縫，只剪你勾的；靜音判定可依底噪建議。' },
      { name: '智能全消：去水印、去字幕、打馬賽克', pro: true, note: '自動偵測或手動框選，模糊、馬賽克、色塊；可限時、跟著車牌或路人臉移動。只處理你有權使用的影片。' },
      { name: '智能全消進階：橢圓框與接力追蹤', pro: true, note: '圓形框、漸入漸出、長片段自動接力追蹤，匯出前提醒跟丟的地方。' },
      { name: '編輯器：⌘K 搜尋、預覽變速、獨奏', pro: false, note: '按 ⌘K 找功能或搜字幕跳時間；預覽 0.5×–2× 變速；獨奏單一軌；靜音記得原音量。' },
      { name: '時間軸：縮圖導覽、標記跳轉、軌高可調', pro: false, note: '長專案用縮圖條快速移動，滾輪縮放對準游標，標記一鍵上下跳，記住你的縮放。' },
      { name: '預覽：平台安全區、音量表、截圖', pro: false, note: '抖音／Reels／Shorts 安全區、雙聲道音量表、一鍵截圖，全螢幕也能暫停拖進度。' },
      { name: '素材上傳：先確認再加入、並行處理、素材體檢', pro: false, note: '多檔上傳有進度、可取消、失敗能重試；影片自動檢查可變幀率與沒有聲音；可只錄聲音。' },
      { name: '常用圖片：Logo 一點就定位', pro: false, note: '每張圖可記住位置、大小與長度，Logo 固定右上角、整支影片；支援搜尋、分組與拖到時間軸' },
      { name: '素材庫：重複合併、比較、一鍵重連', pro: false, note: '右鍵與鍵盤操作、找出重複素材合併、並排比較挑一個、記住入出點、匯出清單' },
      { name: '我的常用：跨專案的素材清單', pro: false, note: 'Logo、片頭、音效一次存好，搜尋、釘選、備註、預覽，換電腦也能匯入清單' },
      { name: '模板：搜尋分類、強度可調、只套用到一段', pro: true, note: '收藏、最近用過、輕中重強度、配樂試聽，比較時直接看到字幕與花字的樣子' },
      { name: '照片快閃', note: '用照片做的短影音：每張照片停一下、慢慢放大，換張閃白，可選運鏡與轉場、對準配樂拍點，影片加照片的專案也能只處理照片片段。' },
      { name: '精彩片段抓取', note: '長影片依字幕密度、強調詞和畫面動態抓出幾段精彩時間窗，勾選後一鍵轉成新專案，或直接匯出成短片檔案。' },
      { name: '開場強度檢查', note: '開場畫面太靜時提醒換成動態較強的片段。' },
      { name: '鏡頭相似度檢查', note: '相鄰片段畫面太像時提醒，可能看不出有剪接。' },
    ],
  },
  {
    title: '匯出與帳戶',
    items: [
      { name: '匯出影片，畫面和預覽一致' },
      { name: '指定檔案大小上限', note: '選 10／25／50／100 MB，自動調整畫質壓進去；壓不進去會直接告訴你，不偷偷降到很糊。' },
      { name: '匯出可續傳', note: '中途關掉分頁，再開同一專案可從上次進度接續。' },
      { name: '同時匯出多個比例', note: '一次匯出 9:16、16:9、1:1，各自下載。' },
      { name: '免費版畫質（含浮水印）', qty: '720p' },
      { name: '高畫質、無浮水印', qty: '1080p／4K', pro: true },
      { name: '4K 影片預覽加速', note: '背景轉成預覽用小檔，拖曳跳轉更順，匯出仍用原檔。' },
      { name: '本機剪輯：原始影片留在你的電腦，不必上傳', note: '剪輯、算圖、匯出都在你的瀏覽器裡完成，影片不會傳到伺服器。' },
      { name: '匯出後自動檢查', note: '匯出完成後抽幾格畫面跟預覽比對、檢查聲音有沒有整段靜音或爆音，有問題在下載前提醒。' },
      { name: '匯出前整體混音量檢查', note: '口白、配樂、音效混在一起後的整體音量跟建議範圍差比較多時會提醒，可以一鍵調整。' },
      { name: '專案存在帳戶裡', note: '剪輯內容、字幕和設定會同步到帳戶；換裝置時需重新提供素材（選回原本的影片檔即可）。' },
      { name: '專案搜尋與排序', note: '「我的專案」可以依名稱搜尋，也能切換依最近更新或名稱排序。' },
      { name: '新增專案範本', note: '空白、音樂短片、Podcast 影片、橫式音樂 MV，先放好背景和音樂波形。' },
    ],
  },
];

const ORDERS: { title: string; who: string; template: string; lines: [string, string][]; total: string }[] = [
  { title: '知識型口播', who: '對著鏡頭講解的創作者', template: 'talk', lines: [['智能口播剪掉停頓與口誤', '12 處'], ['AI 自動字幕，大字樣式', '18 句'], ['重點句貼紙強調', '3 個']], total: '00:52' },
  { title: '美食與旅遊 Vlog', who: '記錄生活、分享景點的人', template: 'food', lines: [['多段素材串接轉場', '5 個'], ['美食濾鏡統一色調', '1 套'], ['無版權配樂，淡入淡出', '1 首']], total: '00:38' },
  { title: '小店家商品介紹', who: '經營網拍或實體店的老闆', template: 'shopeepick', lines: [['疊加商品特寫，子母畫面', '2 層'], ['AI 聲音朗讀介紹', '6 句'], ['價格與優惠標籤貼紙', '2 個']], total: '00:30' },
  { title: '教學與課程片段', who: '老師、講師、職人分享', template: 'minimal', lines: [['疊加螢幕畫面與講者鏡頭', '1 層'], ['鎖定剪好的軌道', '2 條'], ['去除舊影片的 Logo', '1 處']], total: '01:20' },
];

/** 結構化資料：只描述頁面上看得到的內容（方案價格、常見問題） */
function StructuredData() {
  const abs = (p: string) => (SITE_URL ? SITE_URL + p : undefined);
  const org = {
    '@context': 'https://schema.org',
    '@type': 'Organization',
    name: SITE_NAME,
    url: abs('/'),
    logo: abs('/favicon.svg'),
    description: PUBLIC_ROUTES['/'].description,
    sameAs: [],
  };
  const app = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: SITE_NAME,
    url: abs('/'),
    image: abs(OG_IMAGE),
    description: PUBLIC_ROUTES['/'].description,
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Web',
    inLanguage: 'zh-Hant-TW',
    browserRequirements: '需要最新版 Chrome 或 Edge 瀏覽器',
    publisher: { '@type': 'Organization', name: SITE_NAME },
    offers: [
      { '@type': 'Offer', name: '免費版', price: '0', priceCurrency: 'TWD' },
      { '@type': 'Offer', name: '專業版（月費）', price: '399', priceCurrency: 'TWD' },
    ],
  };
  const faq = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })),
  };
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(org).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(app).replace(/</g, '\\u003c') }} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(faq).replace(/</g, '\\u003c') }} />
    </>
  );
}
