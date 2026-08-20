"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowLeft,
  Calendar as CalendarIcon,
  CalendarX,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Link2,
  LogOut,
  Plus,
  Settings,
  Trash2,
  UserPlus,
  Users,
  Video,
  X,
} from "lucide-react"

// ===================================================================
// 予定調整アプリ プロトタイプ（単一ファイル完結・モックデータ）
// バックエンド／API／localStorage は使わず、React state のみで完結する。
// ===================================================================

// --- モックデータ：メンバー ---
// メンバーはグループごとに完全に分離されたデータ（GroupData.members）として持つ。
type Member = { id: string; name: string; color: string; calendar: string }

const MEMBERS: Member[] = [
  { id: "m1", name: "佐藤 一郎", color: "#3b82f6", calendar: "google" },
  { id: "m2", name: "鈴木 花子", color: "#ec4899", calendar: "outlook" },
  { id: "m3", name: "田中 健", color: "#10b981", calendar: "ios" },
  { id: "m4", name: "高橋 美咲", color: "#f59e0b", calendar: "samsung" },
]

// メンバー追加時の色割り当てに使うパレット
const MEMBER_COLOR_PALETTE = ["#3b82f6", "#ec4899", "#10b981", "#f59e0b", "#8b5cf6", "#06b6d4"]

// 連携元カレンダーの表示ラベル
const CALENDAR_LABEL: Record<string, string> = {
  google: "Google",
  outlook: "Outlook",
  ios: "iOS",
  samsung: "Samsung",
}

// --- モックデータ：アカウント（ログイン識別情報のみ） ---
// 本物の認証は使わず、メール／パスワードをこの配列と照合するだけのモック。
// 1つのアカウントは複数グループに所属できるため、会員データ(memberId)やロールはアカウントには持たせず、
// Membership（アカウント×グループの中間テーブル）側で管理する。
type Account = {
  id: string
  name: string
  email: string
  password: string
}

const INITIAL_ACCOUNTS: Account[] = [
  { id: "a1", name: "佐藤 一郎", email: "sato@example.com", password: "password" },
  { id: "a2", name: "鈴木 花子", email: "suzuki@example.com", password: "password" },
  { id: "a3", name: "田中 健", email: "tanaka@example.com", password: "password" },
  { id: "a4", name: "高橋 美咲", email: "takahashi@example.com", password: "password" },
]

// --- モックデータ：グループ ---
type Group = { id: string; name: string }

const INITIAL_GROUPS: Group[] = [{ id: "g1", name: "グループA" }]

// --- モックデータ：所属関係（どのアカウントがどのグループに、どの会員データとして、どの役割で所属するか） ---
type Role = "admin" | "member"
type Membership = {
  id: string
  accountId: string
  groupId: string
  memberId: string // このグループでの Member.id
  role: Role
}

// 佐藤 一郎 がこのグループの作成者なので初期管理者。
const INITIAL_MEMBERSHIPS: Membership[] = [
  { id: "ms1", accountId: "a1", groupId: "g1", memberId: "m1", role: "admin" },
  { id: "ms2", accountId: "a2", groupId: "g1", memberId: "m2", role: "member" },
  { id: "ms3", accountId: "a3", groupId: "g1", memberId: "m3", role: "member" },
  { id: "ms4", accountId: "a4", groupId: "g1", memberId: "m4", role: "member" },
]

// モックの Google Meet URL を発行する（meet.google.com/xxx-xxxx-xxx 形式）。
// 実際の会議室は作らず、指定アカウント用のダミーリンクを生成するだけ。
function generateMeetUrl(): string {
  const chars = "abcdefghijklmnopqrstuvwxyz"
  const seg = (n: number) =>
    Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join("")
  return `https://meet.google.com/${seg(3)}-${seg(4)}-${seg(3)}`
}

type EventItem = {
  id: string
  memberId: string
  title: string
  start: string // "YYYY-MM-DDTHH:MM"
  end: string
}

const JP_WEEK = ["日", "月", "火", "水", "木", "金", "土"]

// 営業時間（空き割合の判定に使う範囲）: 9:00〜19:00
const BUSINESS_START_MIN = 9 * 60
const BUSINESS_END_MIN = 19 * 60

// タイムラインの基準: 1時間 = 60px（＝ 1分 = 1px）。計算を単純化するためこの比率に固定。
const PX_PER_MIN = 1
// 会議枠のスナップ単位（分）
const SNAP_MIN = 15

const pad = (n: number) => String(n).padStart(2, "0")

// 分（0:00起点）を "HH:MM" に整形する
const formatMinutes = (min: number) => `${pad(Math.floor(min / 60))}:${pad(min % 60)}`

// ISO風文字列から日付キー "YYYY-MM-DD" を取り出す
const dateKeyOf = (iso: string) => iso.split("T")[0]
// ISO風文字列の時刻部分を「0:00からの分」に変換する
const minutesOf = (iso: string) => {
  const [h, m] = iso.split("T")[1].split(":").map(Number)
  return h * 60 + m
}

const dateKeyFromDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

// 所要時間の選択肢（分）と表示ラベル
const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120, 180]
const durationLabel = (min: number) => {
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m}分`
  if (m === 0) return `${h}時間`
  return `${h}時間${m}分`
}
// 狭い画面向けの短縮ラベル（例：1h / 1h30 / 45m）。所要時間の選択肢を一行に収める用途。
const durationLabelShort = (min: number) => {
  const h = Math.floor(min / 60)
  const m = min % 60
  if (h === 0) return `${m}m`
  if (m === 0) return `${h}h`
  return `${h}h${m}`
}

// -------------------------------------------------------------------
// モック予定を生成する。
// 「今月」を基準に平日中心で散らばらせ、必ず以下が発生するよう一部を作り込む：
//   ・全員が終日埋まる日（月ビューでグレー・クリック不可の確認用）
//   ・全員が同じ時間帯に埋まる帯（タイムラインの全員埋まり帯の確認用）
// 残りはシード付き擬似乱数で再現性を保ちつつランダム配置する。
// -------------------------------------------------------------------
function buildEvents(year: number, month0: number): EventItem[] {
  const events: EventItem[] = []
  let counter = 1
  const titles = ["定例MTG", "1on1", "商談", "レビュー会", "設計相談", "面談", "研修", "打ち合わせ", "外出", "作業ブロック"]

  // 線形合同法による決定論的な擬似乱数（月ごとに固定シード）
  let seed = (year * 100 + month0 + 1) >>> 0
  const rand = () => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    return seed / 0x7fffffff
  }

  const addEvent = (key: string, memberId: string, startMin: number, dur: number) => {
    const endMin = Math.min(startMin + dur, 20 * 60)
    events.push({
      id: `e${counter++}`,
      memberId,
      title: titles[Math.floor(rand() * titles.length)],
      start: `${key}T${pad(Math.floor(startMin / 60))}:${pad(startMin % 60)}`,
      end: `${key}T${pad(Math.floor(endMin / 60))}:${pad(endMin % 60)}`,
    })
  }

  const daysInMonth = new Date(year, month0 + 1, 0).getDate()

  // 月内の平日リストを集める
  const weekdays: number[] = []
  for (let d = 1; d <= daysInMonth; d++) {
    const wd = new Date(year, month0, d).getDay()
    if (wd !== 0 && wd !== 6) weekdays.push(d)
  }

  // 作り込み1：先頭付近の平日を「全員終日埋まり」にする（グレー日）
  const fullBusyDay = weekdays[Math.min(2, weekdays.length - 1)]
  if (fullBusyDay) {
    const key = `${year}-${pad(month0 + 1)}-${pad(fullBusyDay)}`
    MEMBERS.forEach((m) => addEvent(key, m.id, 9 * 60, 10 * 60)) // 9:00-19:00
  }

  // 作り������み2：別の平日で全員が 13:00-14:00 に埋まる帯を作る（＝全員埋まり帯 + 前後は空き）
  const allBusyBandDay = weekdays[Math.min(5, weekdays.length - 1)]
  if (allBusyBandDay && allBusyBandDay !== fullBusyDay) {
    const key = `${year}-${pad(month0 + 1)}-${pad(allBusyBandDay)}`
    MEMBERS.forEach((m) => addEvent(key, m.id, 13 * 60, 60))
  }

  // 残りはランダム配置。平日の一部にだけメンバーごとの予定を置き、合計が過剰にならないよう間引く。
  for (const d of weekdays) {
    if (d === fullBusyDay) continue
    if (rand() < 0.5) continue // 予定のない平日も作る
    const key = `${year}-${pad(month0 + 1)}-${pad(d)}`
    MEMBERS.forEach((m) => {
      if (rand() < 0.55) {
        const startHour = 8 + Math.floor(rand() * 9) // 8〜16時
        const startMin = startHour * 60 + (rand() < 0.5 ? 0 : 30)
        const dur = [30, 60, 60, 90, 120][Math.floor(rand() * 5)]
        addEvent(key, m.id, startMin, dur)
      }
    })
  }

  // 合計を 40 件以内に抑える（作り込み分は先頭にあるため保持される）
  return events.slice(0, 40)
}

// 区間配列を結合して重なりのない昇順区間にする
function mergeIntervals(intervals: Array<[number, number]>): Array<[number, number]> {
  if (intervals.length === 0) return []
  const sorted = [...intervals].sort((a, b) => a[0] - b[0])
  const merged: Array<[number, number]> = [sorted[0]]
  for (let i = 1; i < sorted.length; i++) {
    const last = merged[merged.length - 1]
    if (sorted[i][0] <= last[1]) {
      last[1] = Math.max(last[1], sorted[i][1])
    } else {
      merged.push(sorted[i])
    }
  }
  return merged
}

// 15分スナップ
const snap = (min: number) => Math.round(min / SNAP_MIN) * SNAP_MIN
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

type ConfirmedMeeting = {
  id: string
  dateKey: string
  startMin: number
  durationMin: number
  title: string
  format: "online" | "offline"
  location: string
  participants: string[]
  message: string
  meetUrl?: string // 管理画面で発行された Google Meet リンク
  hostAccountId?: string // Meet を発行したアカウント
  requesterEmail?: string // 外部の人が予定を入れた場合の連絡先メールアドレス
}

type MeetingBox = {
  startMin: number
  durationMin: number
  invalid: boolean
  title: string
  saved: boolean
  format: "online" | "offline"
  location: string
  participants: string[]
  message: string
  email: string // 外部の人が予定を入れる場合の連絡先メールアドレス（必須）
}

// 各メンバーが「会議を入れたくない時間」を設定する。
// 誰の設定かは調整者に見せないが、埋まり判定には合算して反映する。
// scope で「曜日指定」と「祝日指定」を分けられる：
//   { kind: "weekday", days: number[] } … 指定曜日（0=日〜6=土）に適用
//   { kind: "holiday" }                 … 祝日に適用
type BlockedScope = { kind: "weekday"; days: number[] } | { kind: "holiday" }
type BlockedTime = {
  id: string
  memberId: string
  startMin: number
  endMin: number
  scope: BlockedScope
}

// デモ用の初期NG時間
const WEEKDAYS_ALL = [0, 1, 2, 3, 4, 5, 6]
const DEFAULT_BLOCKED: BlockedTime[] = [
  // 佐藤：平日の昼休みは避けたい
  { id: "b1", memberId: "m1", startMin: 12 * 60, endMin: 13 * 60, scope: { kind: "weekday", days: [1, 2, 3, 4, 5] } },
  // 田中：毎日17時以降は会議を入れたくない
  { id: "b2", memberId: "m3", startMin: 17 * 60, endMin: 24 * 60, scope: { kind: "weekday", days: WEEKDAYS_ALL } },
  // 佐藤：祝日は終日避けたい
  { id: "b3", memberId: "m1", startMin: 0, endMin: 24 * 60, scope: { kind: "holiday" } },
]

// デモ用の日本の祝日（2026年・抜粋）。dateKey（YYYY-MM-DD）で保持する。
const JP_HOLIDAYS = new Set<string>([
  "2026-01-01", // 元日
  "2026-01-12", // 成人の日
  "2026-02-11", // 建国記念の日
  "2026-02-23", // 天皇誕生日
  "2026-03-20", // 春分の日
  "2026-04-29", // 昭和の日
  "2026-05-03", // 憲法記念日
  "2026-05-04", // みどりの日
  "2026-05-05", // こどもの日
  "2026-05-06", // 振替休日
  "2026-07-20", // 海の日
  "2026-08-11", // 山の日
  "2026-09-21", // 敬老の日
  "2026-09-22", // 国民の休日
  "2026-09-23", // 秋分の日
  "2026-10-12", // スポーツの日
  "2026-11-03", // 文化の日
  "2026-11-23", // 勤労感謝の日
])

const isHolidayKey = (dateKey: string) => JP_HOLIDAYS.has(dateKey)

// dateKey（YYYY-MM-DD）からローカル Date を作る
const dateFromKey = (key: string) => {
  const [y, m, d] = key.split("-").map(Number)
  return new Date(y, m - 1, d)
}

// このNG時間が指定日に適用されるか（曜日 or 祝日）
const blockedAppliesOn = (b: BlockedTime, dateKey: string) => {
  if (b.scope.kind === "holiday") return isHolidayKey(dateKey)
  return b.scope.days.includes(dateFromKey(dateKey).getDay())
}

// NG時間セレクタ用：0:00〜24:00 を30分刻みで生成
const TIME_CHOICES = Array.from({ length: 49 }, (_, i) => i * 30)

// --- 管理者が設定する会議ポリシー ---
// hostAccountId  … オンライン会議で自動発行される Google Meet の発行元アカウント
// allowedFormats … 予定を入れる人（外部）が選べる開催形式の制限
// fixedDurationMin … 管理者が所要時間を固定する場合の分数。null なら外部の人が自由に選べる。
type MeetingSettings = {
  hostAccountId: string
  allowedFormats: "online" | "offline" | "both"
  fixedDurationMin: number | null
}

const DEFAULT_SETTINGS: MeetingSettings = {
  hostAccountId: "a1", // 既定は佐藤アカウントの Meet を発行
  allowedFormats: "both",
  fixedDurationMin: null, // 既定は所要時間の指定なし
}

// 管理者が登録する「外部の Meet 発行元アカウント」。
// 会員以外の Google アカウントでも発行元にできるが、登録にはログイン（モック認証）が必要。
type ExternalHost = {
  id: string
  name: string
  email: string
}

// 制限設定から「最初に選べる形式」を返す（外部モーダルの初期値・既定枠に使う）
function defaultFormatOf(allowed: MeetingSettings["allowedFormats"]): "online" | "offline" {
  return allowed === "offline" ? "offline" : "online"
}

// --- グループごとに完全分離されるデータ ---
// メンバー一覧・確定済み予定・会議NG時間・会議ポリシー・外部Meet発行元は、すべてグループ単位で持つ。
type GroupData = {
  members: Member[]
  confirmed: ConfirmedMeeting[]
  blocked: BlockedTime[]
  settings: MeetingSettings
  externalHosts: ExternalHost[]
}

const INITIAL_GROUP_DATA: Record<string, GroupData> = {
  g1: {
    members: MEMBERS,
    confirmed: [],
    blocked: DEFAULT_BLOCKED,
    settings: DEFAULT_SETTINGS,
    externalHosts: [],
  },
}

// グループスコープの setter を作るヘルパー。
// 子コンポーネントには従来通り `value + React.Dispatch<SetStateAction<T>>` の形で渡せるようにする。
function makeGroupSetter<K extends keyof GroupData>(
  groupId: string | null,
  setGroupData: React.Dispatch<React.SetStateAction<Record<string, GroupData>>>,
  key: K,
): React.Dispatch<React.SetStateAction<GroupData[K]>> {
  return (value) => {
    if (!groupId) return
    setGroupData((prev) => {
      const gd = prev[groupId]
      if (!gd) return prev
      const nextVal =
        typeof value === "function" ? (value as (p: GroupData[K]) => GroupData[K])(gd[key]) : value
      return { ...prev, [groupId]: { ...gd, [key]: nextVal } }
    })
  }
}

export default function Page() {
  // 生成した予定は初期表示���月に������
  const [viewMonth, setViewMonth] = useState(() => {
    const now = new Date()
    return new Date(now.getFullYear(), now.getMonth(), 1)
  })

  // 予定は初期表示の月を基準に一度だけ生成する（デモ用のモック予定。既存4会員分のみ）
  const events = useMemo(() => {
    const now = new Date()
    return buildEvents(now.getFullYear(), now.getMonth())
  }, [])

  // 画面遷移：null なら月ビュー、Date ならその日のタイムライン
  const [selectedDate, setSelectedDate] = useState<Date | null>(null)

  // --- グループ横断の状態 ---
  const [accounts, setAccounts] = useState<Account[]>(INITIAL_ACCOUNTS)
  const [groups, setGroups] = useState<Group[]>(INITIAL_GROUPS)
  const [memberships, setMemberships] = useState<Membership[]>(INITIAL_MEMBERSHIPS)
  const [groupData, setGroupData] = useState<Record<string, GroupData>>(INITIAL_GROUP_DATA)

  // ログイン中のアカウントID（null = 未ログイン）
  const [currentUserId, setCurrentUserId] = useState<string | null>(null)
  // 現在表示中のグループID
  const [currentGroupId, setCurrentGroupId] = useState<string | null>(null)
  const currentUser = accounts.find((a) => a.id === currentUserId) ?? null

  // このアカウントが所属する所属関係／グループ一覧
  const myMemberships = useMemo(
    () => memberships.filter((m) => m.accountId === currentUserId),
    [memberships, currentUserId],
  )
  const myGroups = useMemo(
    () => groups.filter((g) => myMemberships.some((m) => m.groupId === g.id)),
    [groups, myMemberships],
  )
  // 譲渡でロールが変わっても即反映されるよう、常に memberships から導出する
  const currentMembership = myMemberships.find((m) => m.groupId === currentGroupId) ?? null
  const isAdmin = currentMembership?.role === "admin"
  const gData = currentGroupId ? groupData[currentGroupId] : undefined

  // ログイン後の画面：カレンダー or 管理画面
  const [screen, setScreen] = useState<"calendar" | "admin">("calendar")
  // 外部モード（予定を入れる人）。ログイン不要で開始できる。
  const [externalMode, setExternalMode] = useState(false)
  // 外部モードで対象にするグループ（グループ発行のURL、または一時的なテスト用リンクから設定される）
  const [externalGroupId, setExternalGroupId] = useState<string | null>(null)
  // 予定キャンセルモード（確定メールに載るキャンセル用リンクから、またはログイン不要で開始できる）
  const [cancelMode, setCancelMode] = useState(false)
  // キャンセルモードで対象にするグループ
  const [cancelGroupId, setCancelGroupId] = useState<string | null>(null)
  // URLパラメータ（?g=グループID）を確認済みかどうか。確認が終わるまでログイン画面などは表示しない。
  const [urlChecked, setUrlChecked] = useState(false)
  // 新しいグループを作成するモーダルの開閉
  const [createGroupOpen, setCreateGroupOpen] = useState(false)
  // 共通設定モーダル（会議NG時間など）の開閉
  const [settingsModalOpen, setSettingsModalOpen] = useState(false)

  // 外部の人は、グループごとに発行された専用URL（?g=グループID）からそのまま予定調整画面に入る。
  // ログイン画面やグループ選択は経由しない。
  // 確定メールに載る「キャンセルはこちら」リンクは ?g=グループID&cancel=1 の形を想定し、
  // このURLを開くと直接キャンセル画面（メールアドレス入力）に入る。
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const groupIdFromUrl = params.get("g")
    const isCancelLink = params.get("cancel") === "1"
    if (groupIdFromUrl && isCancelLink) {
      setCancelGroupId(groupIdFromUrl)
      setCancelMode(true)
    } else if (groupIdFromUrl) {
      setExternalGroupId(groupIdFromUrl)
      setExternalMode(true)
    }
    setUrlChecked(true)
  }, [])

  // 選択中メンバー（空き判定に使う対象）。グループを切り替えたら全員 on にリセットする。
  const [activeMembers, setActiveMembers] = useState<string[]>([])
  useEffect(() => {
    if (currentGroupId && groupData[currentGroupId]) {
      setActiveMembers(groupData[currentGroupId].members.map((m) => m.id))
    }
    // グループ切替時だけリセットしたいので、メンバー変化では発火させない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentGroupId])

  const toggleMember = (id: string) => {
    setActiveMembers((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  // 現在のグループにスコープした setter（子コンポーネントには従来通り value+setter で渡す）
  const setConfirmed = makeGroupSetter(currentGroupId, setGroupData, "confirmed")
  const setBlocked = makeGroupSetter(currentGroupId, setGroupData, "blocked")
  const setSettings = makeGroupSetter(currentGroupId, setGroupData, "settings")
  const setExternalHosts = makeGroupSetter(currentGroupId, setGroupData, "externalHosts")

  // 外部モード用：対象グループにスコープした setter
  const setExternalConfirmed = makeGroupSetter(externalGroupId, setGroupData, "confirmed")

  // キャンセルモード用：対象グループにスコープした setter
  const setCancelConfirmed = makeGroupSetter(cancelGroupId, setGroupData, "confirmed")

  // 発行元アカウントの表示名を会員／外部の両方から解決する（外部Meet発行元は表示中グループのものを見る）
  const resolveHostName = (id?: string, forGroupId?: string | null) =>
    accounts.find((a) => a.id === id)?.name ??
    (forGroupId ? groupData[forGroupId]?.externalHosts.find((h) => h.id === id)?.name : undefined) ??
    "―"

  // 招待メールアドレスから、既存アカウントに一致させるか新規アカウントを作るかを解決する。
  // 呼び出し側が新しく作った Account をまとめて state に流すので、ここでは何も setState しない。
  const resolveInvitee = (
    rawEmail: string,
    seenEmails: Set<string>,
  ): { accountId: string; memberName: string; newAccount: Account | null } | null => {
    const email = rawEmail.trim()
    if (!email) return null
    const existing = accounts.find((a) => a.email.toLowerCase() === email.toLowerCase())
    if (existing) return { accountId: existing.id, memberName: existing.name, newAccount: null }
    if (seenEmails.has(email.toLowerCase())) return null // 招待リスト内の重複メールはスキップ
    seenEmails.add(email.toLowerCase())
    const accountId = `a${Date.now()}${Math.random().toString(36).slice(2, 6)}`
    const memberName = email.split("@")[0]
    return { accountId, memberName, newAccount: { id: accountId, name: memberName, email, password: "" } }
  }

  // 新しいグループを1つ作り、自分を管理者としてそのグループに切り替える。
  // inviteEmails が渡された場合は、作成と同時にそのメールアドレスも会員として追加する。
  const createGroup = (name: string, accountId: string, memberName: string, inviteEmails: string[] = []) => {
    const groupId = `g${Date.now()}`
    const creatorMemberId = `m${Date.now()}`
    const newMembers: Member[] = [
      { id: creatorMemberId, name: memberName, color: MEMBER_COLOR_PALETTE[0], calendar: "google" },
    ]
    const newMemberships: Membership[] = [
      { id: `ms${Date.now()}`, accountId, groupId, memberId: creatorMemberId, role: "admin" },
    ]
    const newAccounts: Account[] = []
    const seenEmails = new Set<string>()

    inviteEmails.forEach((email, i) => {
      const resolved = resolveInvitee(email, seenEmails)
      if (!resolved) return
      const memberId = `m${Date.now()}${i}`
      newMembers.push({
        id: memberId,
        name: resolved.memberName || "新しいメンバー",
        color: MEMBER_COLOR_PALETTE[newMembers.length % MEMBER_COLOR_PALETTE.length],
        calendar: "google",
      })
      if (resolved.newAccount) newAccounts.push(resolved.newAccount)
      newMemberships.push({ id: `ms${Date.now()}${i}`, accountId: resolved.accountId, groupId, memberId, role: "member" })
    })

    setGroups((prev) => [...prev, { id: groupId, name }])
    if (newAccounts.length) setAccounts((prev) => [...prev, ...newAccounts])
    setMemberships((prev) => [...prev, ...newMemberships])
    setGroupData((prev) => ({
      ...prev,
      [groupId]: {
        members: newMembers,
        confirmed: [],
        blocked: [],
        settings: DEFAULT_SETTINGS,
        externalHosts: [],
      },
    }))
    setCurrentGroupId(groupId)
    return groupId
  }

  // 既存グループにメンバーを1人追加する（管理画面・カレンダーの「メンバー追加」ボタン共通）。
  // メールアドレスだけで追加できる。エラーがあれば文字列を返す。
  const addMemberToGroup = (groupId: string, rawEmail: string): string | null => {
    const email = rawEmail.trim()
    if (!email) return "メールアドレスを入力してください。"

    const groupMemberships = memberships.filter((m) => m.groupId === groupId)
    let accountId: string
    let memberName: string

    const existing = accounts.find((a) => a.email.toLowerCase() === email.toLowerCase())
    if (existing) {
      if (groupMemberships.some((m) => m.accountId === existing.id)) {
        return "このメールアドレスは既にこのグループのメンバーです。"
      }
      accountId = existing.id
      memberName = existing.name
    } else {
      accountId = `a${Date.now()}`
      memberName = email.split("@")[0]
      setAccounts((prev) => [...prev, { id: accountId, name: memberName, email, password: "" }])
    }

    const memberId = `m${Date.now()}`
    setMemberships((prev) => [...prev, { id: `ms${Date.now()}`, accountId, groupId, memberId, role: "member" }])
    setGroupData((prev) => {
      const gd = prev[groupId]
      if (!gd) return prev
      return {
        ...prev,
        [groupId]: {
          ...gd,
          members: [
            ...gd.members,
            {
              id: memberId,
              name: memberName || "新しいメンバー",
              color: MEMBER_COLOR_PALETTE[gd.members.length % MEMBER_COLOR_PALETTE.length],
              calendar: "google",
            },
          ],
        },
      }
    })
    // 追加したメンバーは、今表示中のグループなら選択済み（オン）にする
    if (groupId === currentGroupId) {
      setActiveMembers((prev) => [...prev, memberId])
    }
    return null
  }

  // メンバーをグループから削除する（管理者のみ）。所属関係・グループのメンバー一覧・
  // 表示中のメンバー選択（activeMembers）から取り除く。
  const removeMemberFromGroup = (groupId: string, memberId: string) => {
    setMemberships((prev) => prev.filter((m) => !(m.groupId === groupId && m.memberId === memberId)))
    setGroupData((prev) => {
      const gd = prev[groupId]
      if (!gd) return prev
      return { ...prev, [groupId]: { ...gd, members: gd.members.filter((m) => m.id !== memberId) } }
    })
    setActiveMembers((prev) => prev.filter((id) => id !== memberId))
  }

  // グループを削除する（管理者のみ）。所属関係とグループデータも一緒に削除し、
  // 削除したグループを表示中だった場合はグループ一覧画面に戻す。
  const deleteGroup = (groupId: string) => {
    setGroups((prev) => prev.filter((g) => g.id !== groupId))
    setMemberships((prev) => prev.filter((m) => m.groupId !== groupId))
    setGroupData((prev) => {
      const { [groupId]: _removed, ...rest } = prev
      return rest
    })
    if (currentGroupId === groupId) {
      setCurrentGroupId(null)
      setScreen("calendar")
      setSelectedDate(null)
    }
  }

  // URLパラメータ（?g=グループID）の確認が終わるまで���何も表示しない（ログイン画面が一瞬出るのを防ぐ）
  if (!urlChecked) return null

  // --- 外部モード（予定を入れる人）---
  // 内部情報は見えず、メンバー選択もできない。全メンバーで空きを判定する。
  // 通常はグループごとに発行されたURL（?g=グループID）からこのモードに入るため、
  // グループを選ぶ画面を経由することはない。以下のグループ選択画面は、URLなしで一時的に
  // 外部の人の画面を確認するためのテスト用の入り口。
  if (externalMode) {
    if (!externalGroupId) {
      return (
        <div className="min-h-screen bg-slate-50 text-slate-800">
          <ExternalHeader onExit={() => setExternalMode(false)} />
          <ExternalGroupPicker groups={groups} onSelect={(id) => setExternalGroupId(id)} />
        </div>
      )
    }
    const eData = groupData[externalGroupId]
    const eMemberIds = eData.members.map((m) => m.id)
    return (
      <div className="flex h-[100dvh] flex-col overflow-hidden bg-slate-50 text-slate-800">
        <ExternalHeader
          onExit={() => {
            setExternalMode(false)
            setSelectedDate(null)
            setExternalGroupId(null)
          }}
          onChangeGroup={() => {
            setSelectedDate(null)
            setExternalGroupId(null)
          }}
          onOpenCancel={() => {
            setCancelGroupId(externalGroupId)
            setCancelMode(true)
          }}
        />
        {selectedDate ? (
          <DayTimeline
            external
            date={selectedDate}
            events={events}
            members={eData.members}
            activeMembers={eMemberIds}
            toggleMember={() => {}}
            confirmed={eData.confirmed}
            setConfirmed={setExternalConfirmed}
            blocked={eData.blocked}
            settings={eData.settings}
            hostName={resolveHostName(eData.settings.hostAccountId, externalGroupId)}
            onChangeDate={(d) => setSelectedDate(d)}
            onBack={() => setSelectedDate(null)}
          />
        ) : (
          <MonthView
            external
            viewMonth={viewMonth}
            setViewMonth={setViewMonth}
            events={events}
            members={eData.members}
            activeMembers={eMemberIds}
            toggleMember={() => {}}
            confirmed={eData.confirmed}
            blocked={eData.blocked}
            onSelectDate={(d) => setSelectedDate(d)}
          />
        )}
      </div>
    )
  }

  // --- キャンセルモード（確定メールの「キャンセルはこちら」リンクから入る、ログイン不要）---
  // 予約時に入力したメールアドレスで自分の予定を検索し、キャンセルできる。
  if (cancelMode) {
    if (!cancelGroupId) {
      return (
        <div className="min-h-screen bg-slate-50 text-slate-800">
          <CancelHeader onExit={() => setCancelMode(false)} />
          <ExternalGroupPicker
            groups={groups}
            onSelect={(id) => setCancelGroupId(id)}
            title="グループを選択"
            description="本来は確定メールに記載されたリンクからこの画面に入ります。ここでは動作確認のため、一時的にグループを選んでキャンセル画面を表示できます。"
          />
        </div>
      )
    }
    const cData = groupData[cancelGroupId]
    return (
      <div className="min-h-screen bg-slate-50 text-slate-800">
        <CancelHeader
          onExit={() => {
            setCancelMode(false)
            setCancelGroupId(null)
          }}
        />
        <CancelScreen confirmed={cData.confirmed} setConfirmed={setCancelConfirmed} />
      </div>
    )
  }

  // 未ログインならログイン画面（外部�����ードへの導線もここから）
  if (!currentUser) {
    return (
      <LoginScreen
        accounts={accounts}
        onLogin={(a) => {
          setCurrentUserId(a.id)
          // ログイン直後はグ��ープ一覧（トップ画面）を表示し、選んだグループの調整画面に入る
          setCurrentGroupId(null)
        }}
        onSignup={({ name, email, password }) => {
          // メール重複チェック（モック認証）
          if (accounts.some((a) => a.email.toLowerCase() === email.toLowerCase())) {
            return "このメールアドレスは既に登録されています。"
          }
          const id = `a${Date.now()}`
          setAccounts((prev) => [...prev, { id, name, email, password }])
          // 招待してくれる人がまだいないので、まず自分専用のグループを1つ作る
          createGroup(`${name}のグループ`, id, name)
          setCurrentUserId(id) // 作成後はそのままログイン
          return null
        }}
        onExternal={() => setExternalMode(true)}
        onCancelTest={() => setCancelMode(true)}
      />
    )
  }

  const logout = () => {
    setCurrentUserId(null)
    setCurrentGroupId(null)
    setScreen("calendar")
    setSelectedDate(null)
  }

  // ログイン直後（またはグループ一覧に戻ったとき）はトップ画面としてグループ一覧を表示する。
  // ここから選んだグループの調整画面に入る。
  if (!currentGroupId) {
    return (
      <GroupListScreen
        userName={currentUser.name}
        groups={myGroups}
        onSelectGroup={(id) => {
          setCurrentGroupId(id)
          setScreen("calendar")
          setSelectedDate(null)
        }}
        onCreateGroup={() => setCreateGroupOpen(true)}
        onLogout={logout}
      >
        {createGroupOpen && (
          <CreateGroupModal
            onClose={() => setCreateGroupOpen(false)}
            onCreate={(name, inviteEmails) => {
              if (!currentUser) return
              createGroup(name, currentUser.id, currentUser.name, inviteEmails)
              setScreen("calendar")
              setSelectedDate(null)
              setCreateGroupOpen(false)
            }}
          />
        )}
      </GroupListScreen>
    )
  }

  // ここま���で gData は必ず存在する（グループを選択済み）
  if (!gData) return null

  // --- 内部モード（ログイン後の共通シェル）---
  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-slate-50 text-slate-800">
      <AppHeader
        user={currentUser}
        isAdmin={isAdmin}
        screen={screen}
        setScreen={setScreen}
        onLogout={logout}
        onOpenSettings={() => setSettingsModalOpen(true)}
        groupId={currentGroupId}
        groupName={groups.find((g) => g.id === currentGroupId)?.name ?? ""}
        onBackToGroups={() => setCurrentGroupId(null)}
      />

      {screen === "admin" && isAdmin ? (
        <ManagementScreen
          groupId={currentGroupId}
          groupName={groups.find((g) => g.id === currentGroupId)?.name ?? ""}
          members={gData.members}
          accounts={accounts}
          memberships={memberships}
          setMemberships={setMemberships}
          currentUserId={currentUser.id}
          confirmed={gData.confirmed}
          setConfirmed={setConfirmed}
          settings={gData.settings}
          setSettings={setSettings}
          externalHosts={gData.externalHosts}
          setExternalHosts={setExternalHosts}
          resolveHostName={(id) => resolveHostName(id, currentGroupId)}
          onRemoveMember={(memberId) => removeMemberFromGroup(currentGroupId, memberId)}
          onDeleteGroup={() => deleteGroup(currentGroupId)}
        />
      ) : selectedDate ? (
        <DayTimeline
          date={selectedDate}
          events={events}
          members={gData.members}
          activeMembers={activeMembers}
          toggleMember={toggleMember}
          confirmed={gData.confirmed}
          setConfirmed={setConfirmed}
          blocked={gData.blocked}
          settings={gData.settings}
          hostName={resolveHostName(gData.settings.hostAccountId, currentGroupId)}
          onChangeDate={(d) => setSelectedDate(d)}
          onBack={() => setSelectedDate(null)}
          onAddMember={(email) => addMemberToGroup(currentGroupId, email)}
        />
      ) : (
        <MonthView
          viewMonth={viewMonth}
          setViewMonth={setViewMonth}
          events={events}
          members={gData.members}
          activeMembers={activeMembers}
          toggleMember={toggleMember}
          confirmed={gData.confirmed}
          blocked={gData.blocked}
          onSelectDate={(d) => setSelectedDate(d)}
          onAddMember={(email) => addMemberToGroup(currentGroupId, email)}
        />
      )}

      {settingsModalOpen && (
        <SettingsModal
          members={gData.members}
          blocked={gData.blocked}
          setBlocked={setBlocked}
          onClose={() => setSettingsModalOpen(false)}
        />
      )}
    </div>
  )
}

// ===================================================================
// ログイン画面（モック認証：メール／パスワードを ACCOUNTS と照合）
// ===================================================================
function LoginScreen({
  accounts,
  onLogin,
  onSignup,
  onExternal,
  onCancelTest,
}: {
  accounts: Account[]
  onLogin: (a: Account) => void
  onSignup: (data: { name: string; email: string; password: string }) => string | null
  onExternal: () => void
  onCancelTest: () => void
}) {
  const [mode, setMode] = useState<"login" | "signup">("login")
  const [name, setName] = useState("")
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    if (mode === "login") {
      const account = accounts.find((a) => a.email === email.trim() && a.password === password)
      if (!account) {
        setError("メールアドレスまたはパスワードが正しくありません。")
        return
      }
      setError("")
      onLogin(account)
    } else {
      if (!name.trim() || !email.trim() || !password) {
        setError("名前・メールアドレス・パスワードをすべて入力してください。")
        return
      }
      // onSignup が重複などのエラー文言を返したら表示、null なら成功（そのままログイン）
      const err = onSignup({ name: name.trim(), email: email.trim(), password })
      if (err) {
        setError(err)
        return
      }
      setError("")
    }
  }

  // ログイン／作成モード切替時に入力とエラーをリセット
  const switchMode = (next: "login" | "signup") => {
    setMode(next)
    setError("")
    setName("")
    setEmail("")
    setPassword("")
  }

  const isSignup = mode === "signup"

  return (
    <main className="flex min-h-screen items-center justify-center bg-slate-50 px-4 text-slate-800">
      <div className="w-full max-w-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500 text-white">
            <CalendarIcon className="h-6 w-6" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">connect</h1>
          <p className="mt-1 text-sm text-slate-500">
            {isSignup ? "新しいアカウントを作成してください" : "アカウントでログインしてください"}
          </p>
        </div>

        {/* ロ��イン / ア��ウン��作成 タブ */}
        <div className="mb-4 flex rounded-lg border border-slate-200 bg-slate-100 p-1 text-sm">
          <button
            onClick={() => switchMode("login")}
            className={`flex-1 rounded-md py-1.5 font-medium transition ${
              !isSignup ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
            }`}
          >
            ログイン
          </button>
          <button
            onClick={() => switchMode("signup")}
            className={`flex-1 rounded-md py-1.5 font-medium transition ${
              isSignup ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
            }`}
          >
            アカウント作成
          </button>
        </div>

        <form onSubmit={submit} className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          {isSignup && (
            <>
              <label className="mb-1 block text-xs font-medium text-slate-500">名前</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例：山田 太郎"
                className="mb-4 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-400"
              />
            </>
          )}
          <label className="mb-1 block text-xs font-medium text-slate-500">メールアドレス</label>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="mb-4 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-400"
          />
          <label className="mb-1 block text-xs font-medium text-slate-500">パスワード</label>
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="mb-4 w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-400"
          />
          {error && <p className="mb-3 text-xs text-red-500">{error}</p>}
          <button
            type="submit"
            className="w-full rounded-lg bg-sky-500 py-2.5 text-sm font-medium text-white hover:bg-sky-600"
          >
            {isSignup ? "アカウントを作成" : "ログイン"}
          </button>
        </form>

        {/* 外部の人（予定を入れる人）は、通常グループごとに発行された専用URLから直接入るため
            ログイン画面は経由しない。以下は動作確認用の一時的な入り口。 */}
        <div className="mt-4 flex items-center gap-3">
          <span className="h-px flex-1 bg-slate-200" />
          <span className="text-xs text-slate-400">または</span>
          <span className="h-px flex-1 bg-slate-200" />
        </div>
        <button
          onClick={onExternal}
          className="mt-4 w-full rounded-lg border border-dashed border-slate-300 bg-white py-2.5 text-sm font-medium text-slate-500 hover:bg-slate-50"
        >
          テスト用：外部の方の画面を確認する
        </button>
        <button
          onClick={onCancelTest}
          className="mt-2 w-full rounded-lg border border-dashed border-slate-300 bg-white py-2.5 text-sm font-medium text-slate-500 hover:bg-slate-50"
        >
          テスト用：予定のキャンセル画面を確認する
        </button>

        {/* デモ用のログイン情報 */}
        {!isSignup && (
          <div className="mt-4 rounded-xl border border-slate-200 bg-white p-4 text-xs text-slate-500">
            <p className="mb-2 font-medium text-slate-600">デモ用アカウント</p>
            <p>管理者（グループ作成者）：sato@example.com / password</p>
            <p>会員：suzuki@example.com / password</p>
          </div>
        )}
      </div>
    </main>
  )
}

// ===================================================================
// 外部モード用のシンプルなヘッダー（画面切替・ログアウトは持たない）
// ===================================================================
function ExternalHeader({
  onExit,
  onChangeGroup,
  onOpenCancel,
}: {
  onExit: () => void
  onChangeGroup?: () => void
  onOpenCancel?: () => void
}) {
  return (
    <header className="sticky top-0 z-40 flex-shrink-0 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-3 sm:gap-4 sm:px-4">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500 text-white">
            <CalendarIcon className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold text-slate-900">予定を入れる</span>
        </div>
        <div className="flex items-center gap-2">
          {onOpenCancel && (
            <button
              onClick={onOpenCancel}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              予定をキャンセルする
            </button>
          )}
          {onChangeGroup && (
            <button
              onClick={onChangeGroup}
              className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              グループを変更
            </button>
          )}
          <button
            onClick={onExit}
            className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            終了
          </button>
        </div>
      </div>
    </header>
  )
}

// ===================================================================
// 外部モード：どのグループの予定調整かを選ぶ画面
// ===================================================================
function ExternalGroupPicker({
  groups,
  onSelect,
  title = "グループを選択",
  description = "本来は各グループのメンバーが発行する専用URLからこの画面に入ります。ここでは動作確認のため、一時的にグループを選んで外部の方の画面を表示できます。",
}: {
  groups: Group[]
  onSelect: (groupId: string) => void
  title?: string
  description?: string
}) {
  return (
    <main className="flex min-h-[80vh] items-center justify-center px-4">
      <div className="w-full max-w-sm">
        <p className="mb-2 text-center text-[11px] font-medium text-amber-600">テスト用の入り口です</p>
        <h1 className="mb-1 text-center text-lg font-semibold text-slate-900">{title}</h1>
        <p className="mb-5 text-center text-sm leading-relaxed text-slate-500">{description}</p>
        <div className="space-y-2">
          {groups.map((g) => (
            <button
              key={g.id}
              onClick={() => onSelect(g.id)}
              className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-sm transition hover:border-sky-300 hover:bg-sky-50"
            >
              <span className="flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-600">
                <Users className="h-4 w-4" />
              </span>
              <span className="text-sm font-medium text-slate-800">{g.name}</span>
            </button>
          ))}
          {groups.length === 0 && (
            <p className="text-center text-sm text-slate-400">利用できるグループがありません。</p>
          )}
        </div>
      </div>
    </main>
  )
}

// ===================================================================
// キャンセルモード用のシンプルなヘッダー
// ===================================================================
function CancelHeader({ onExit }: { onExit: () => void }) {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-rose-500 text-white">
            <CalendarX className="h-4 w-4" />
          </div>
          <span className="text-sm font-semibold text-slate-900">予定のキャンセル</span>
        </div>
        <button
          onClick={onExit}
          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
        >
          終了
        </button>
      </div>
    </header>
  )
}

// ===================================================================
// キャンセル画面：確定メールに書かれたメールアドレスを入力し、
// それに紐づく確定済みの予定を検索してキャンセルする。
// ===================================================================
function CancelScreen({
  confirmed,
  setConfirmed,
}: {
  confirmed: ConfirmedMeeting[]
  setConfirmed: React.Dispatch<React.SetStateAction<ConfirmedMeeting[]>>
}) {
  const [email, setEmail] = useState("")
  const [searched, setSearched] = useState(false)
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null)
  const [justCancelled, setJustCancelled] = useState(false)

  const normalizedQuery = email.trim().toLowerCase()

  const results = useMemo(() => {
    if (!searched || !normalizedQuery) return []
    return confirmed
      .filter((c) => c.requesterEmail?.trim().toLowerCase() === normalizedQuery)
      .sort((a, b) => (a.dateKey === b.dateKey ? a.startMin - b.startMin : a.dateKey < b.dateKey ? -1 : 1))
  }, [confirmed, searched, normalizedQuery])

  const cancelTarget = confirmed.find((c) => c.id === cancelTargetId) ?? null

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    setJustCancelled(false)
    setSearched(true)
  }

  const handleCancel = () => {
    if (!cancelTargetId) return
    setConfirmed((prev) => prev.filter((c) => c.id !== cancelTargetId))
    setCancelTargetId(null)
    setJustCancelled(true)
  }

  return (
    <main className="mx-auto max-w-lg px-4 py-10">
      <div className="mb-6 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-xl bg-rose-500 text-white">
          <CalendarX className="h-6 w-6" />
        </div>
        <h1 className="text-xl font-bold tracking-tight text-slate-900">予定のキャンセル</h1>
        <p className="mt-1 text-sm leading-relaxed text-slate-500">
          予約時に入力したメールアドレスを入力してください。ご本人の予定が見つかったらキャンセルできます。
        </p>
      </div>

      <form
        onSubmit={handleSearch}
        className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"
      >
        <label className="mb-1 block text-xs font-medium text-slate-500">メールアドレス</label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            type="email"
            required
            value={email}
            onChange={(e) => {
              setEmail(e.target.value)
              setSearched(false)
              setJustCancelled(false)
            }}
            placeholder="you@example.com"
            className="flex-1 rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-white hover:bg-sky-600"
          >
            予定を検索
          </button>
        </div>
      </form>

      {justCancelled && (
        <div className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          予定をキャンセルしました。
        </div>
      )}

      {searched &&
        (results.length === 0 ? (
          <p className="text-center text-sm text-slate-400">
            該当する予定が見つかりませんでした。予約時に入力したメールアドレスをご確認ください。
          </p>
        ) : (
          <ul className="space-y-3">
            {results.map((c) => {
              const [y, m, d] = c.dateKey.split("-").map(Number)
              const wd = JP_WEEK[new Date(y, m - 1, d).getDay()]
              return (
                <li key={c.id} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{c.title || "面談"}</p>
                      <p className="mt-0.5 text-xs text-slate-500">
                        {m}月{d}日({wd}) {formatMinutes(c.startMin)}–{formatMinutes(c.startMin + c.durationMin)}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {c.format === "online" ? "オンライン" : "対面"}
                        {c.format === "offline" && c.location ? ` ・ ${c.location}` : ""}
                      </p>
                    </div>
                    <button
                      onClick={() => setCancelTargetId(c.id)}
                      className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> キャンセルする
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        ))}

      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h3 className="mb-2 text-sm font-semibold text-slate-900">予定をキャンセルしますか？</h3>
            <p className="mb-5 text-sm leading-relaxed text-slate-600">
              {(() => {
                const [y, m, d] = cancelTarget.dateKey.split("-").map(Number)
                const wd = JP_WEEK[new Date(y, m - 1, d).getDay()]
                return `${m}月${d}日(${wd}) ${formatMinutes(cancelTarget.startMin)}–${formatMinutes(cancelTarget.startMin + cancelTarget.durationMin)} の予定をキャンセルします。この操作は取り消せません。`
              })()}
            </p>
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setCancelTargetId(null)}
                className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
              >
                やめる
              </button>
              <button
                onClick={handleCancel}
                className="rounded-lg bg-rose-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-rose-600"
              >
                キャンセルする
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}

// ===================================================================
// ログイン後の共通ヘッダー（ユーザー表示・画面切替・ログアウト）
// ===================================================================
function AppHeader({
  user,
  isAdmin,
  screen,
  setScreen,
  onLogout,
  onOpenSettings,
  groupId,
  groupName,
  onBackToGroups,
}: {
  user: Account
  isAdmin: boolean
  screen: "calendar" | "admin"
  setScreen: (s: "calendar" | "admin") => void
  onLogout: () => void
  onOpenSettings: () => void
  groupId: string
  groupName: string
  onBackToGroups: () => void
}) {
  return (
    <header className="sticky top-0 z-40 flex-shrink-0 border-b border-slate-200 bg-white/90 backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-3 py-3 sm:gap-4 sm:px-4">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-lg bg-sky-500 text-white">
              <CalendarIcon className="h-4 w-4" />
            </div>
            <span className="hidden text-base font-bold tracking-tight text-slate-900 sm:inline">connect</span>
          </div>
          <button
            onClick={onBackToGroups}
            className="flex min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50"
          >
            <ArrowLeft className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" />
            <span className="max-w-[80px] truncate sm:max-w-none">{groupName}</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* 管理者のみ画面切替タブを表示 */}
          {isAdmin && (
            <nav className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                onClick={() => setScreen("calendar")}
                aria-label="調整カレンダー"
                className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium sm:px-2.5 ${
                  screen === "calendar" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                }`}
              >
                <CalendarIcon className="h-3.5 w-3.5" /> <span className="hidden sm:inline">調整カレンダー</span>
              </button>
              <button
                onClick={() => setScreen("admin")}
                aria-label="管理画面"
                className={`flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium sm:px-2.5 ${
                  screen === "admin" ? "bg-white text-slate-900 shadow-sm" : "text-slate-500"
                }`}
              >
                <Settings className="h-3.5 w-3.5" /> <span className="hidden sm:inline">管理画面</span>
              </button>
            </nav>
          )}

          <span className="hidden text-xs text-slate-500 lg:inline">
            {user.name}
            {isAdmin && <span className="ml-1 rounded bg-sky-100 px-1.5 py-0.5 text-sky-600">管理者</span>}
          </span>
          <ShareUrlButton groupId={groupId} groupName={groupName} />
          <button
            onClick={onOpenSettings}
            aria-label="設定"
            className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 sm:px-2.5"
          >
            <Settings className="h-3.5 w-3.5" /> <span className="hidden sm:inline">設定</span>
          </button>
          <button
            onClick={onLogout}
            aria-label="ログアウト"
            className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 sm:px-2.5"
          >
            <LogOut className="h-3.5 w-3.5" /> <span className="hidden sm:inline">ログアウト</span>
          </button>
        </div>
      </div>
    </header>
  )
}

// ===================================================================
// 予定調整URLの発行ボタン（会員なら誰でも発行できる。外部の人はこのURLからログイン不要で入る）
// ===================================================================
function ShareUrlButton({ groupId, groupName }: { groupId: string; groupName: string }) {
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const [url, setUrl] = useState("")

  useEffect(() => {
    if (open) {
      setUrl(`${window.location.origin}${window.location.pathname}?g=${groupId}`)
      setCopied(false)
    }
  }, [open, groupId])

  const copy = () => {
    navigator.clipboard?.writeText(url)
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <div className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-label="URLを発行"
        className="flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 sm:px-2.5"
      >
        <Link2 className="h-3.5 w-3.5" /> <span className="hidden sm:inline">URLを発行</span>
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className="fixed left-1/2 top-16 z-50 w-[calc(100vw-1.5rem)] max-w-sm -translate-x-1/2 rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-1.5 sm:w-80 sm:translate-x-0"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="mb-1 text-xs font-medium text-slate-700">「{groupName}」の予定調整URL</p>
            <p className="mb-2.5 text-[11px] leading-relaxed text-slate-400">
              このURLを共有すると、外部の方はログインなしで予定を入れられます。
            </p>
            <div className="flex items-center gap-1.5">
              <input
                readOnly
                value={url}
                onFocus={(e) => e.target.select()}
                className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-600 outline-none"
              />
              <button
                onClick={copy}
                className="flex flex-shrink-0 items-center gap-1 rounded-lg bg-sky-500 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-sky-600"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? "コピー済み" : "コピー"}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}

// ===================================================================
// グループ切り替えドロップダウン（ヘッダーに表示）
// ===================================================================
function GroupListScreen({
  userName,
  groups,
  onSelectGroup,
  onCreateGroup,
  onLogout,
  children,
}: {
  userName: string
  groups: Group[]
  onSelectGroup: (id: string) => void
  onCreateGroup: () => void
  onLogout: () => void
  children?: React.ReactNode
}) {
  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      <header className="border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-sky-500 text-white">
              <CalendarIcon className="h-4 w-4" />
            </div>
            <span className="text-base font-bold tracking-tight text-slate-900">connect</span>
          </div>
          <button
            onClick={onLogout}
            className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            <LogOut className="h-3.5 w-3.5" /> ログアウト
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-lg font-semibold text-slate-900">{userName} さんのグループ</h1>
        <p className="mt-1 text-sm text-slate-500">
          予定調整をしたいグループを選んでください。新しいグループもここから作成できます。
        </p>

        <ul className="mt-6 space-y-2">
          {groups.map((g) => (
            <li key={g.id}>
              <button
                onClick={() => onSelectGroup(g.id)}
                className="flex w-full items-center gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3.5 text-left shadow-sm transition hover:border-sky-300 hover:bg-sky-50"
              >
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-sky-100 text-sky-600">
                  <Users className="h-4 w-4" />
                </span>
                <span className="text-sm font-medium text-slate-800">{g.name}</span>
              </button>
            </li>
          ))}
          {groups.length === 0 && (
            <li className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-400">
              まだグループがありません。新しいグループを作成してください。
            </li>
          )}
        </ul>

        <button
          onClick={onCreateGroup}
          className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 px-4 py-3 text-sm font-medium text-sky-600 transition hover:border-sky-400 hover:bg-sky-50"
        >
          <Plus className="h-4 w-4" /> 新しいグループを作成
        </button>
      </main>

      {children}
    </div>
  )
}

// ===================================================================
// 新しいグループを作成するモーダル
// ===================================================================
type InviteRow = { id: number; email: string }

function CreateGroupModal({
  onClose,
  onCreate,
}: {
  onClose: () => void
  onCreate: (name: string, inviteEmails: string[]) => void
}) {
  const [name, setName] = useState("")
  const [error, setError] = useState("")
  const [invites, setInvites] = useState<InviteRow[]>([{ id: 0, email: "" }])
  const nextId = useRef(1)

  const updateInvite = (id: number, value: string) => {
    setInvites((prev) => prev.map((r) => (r.id === id ? { ...r, email: value } : r)))
  }

  const addInviteRow = () => {
    setInvites((prev) => [...prev, { id: nextId.current++, email: "" }])
  }

  const removeInviteRow = (id: number) => {
    setInvites((prev) => prev.filter((r) => r.id !== id))
  }

  const submit = () => {
    if (!name.trim()) {
      setError("グループ名を入力してください。")
      return
    }
    const inviteEmails = invites.map((r) => r.email.trim()).filter(Boolean)
    onCreate(name.trim(), inviteEmails)
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div
        className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between">
          <h3 className="text-sm font-semibold text-slate-900">新し���グ���ープを作成</h3>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="閉じる">
            <X className="h-5 w-5" />
          </button>
        </div>
        <label className="mb-1 block text-xs font-medium text-slate-500">グループ名</label>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例：営業チーム"
          className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-sky-400"
          autoFocus
        />

        <div className="mt-4">
          <label className="mb-1.5 block text-xs font-medium text-slate-500">
            メンバーを招待（任意・あとからでも追加できます）
          </label>
          <div className="space-y-2">
            {invites.map((row) => (
              <div key={row.id} className="flex items-center gap-1.5">
                <input
                  type="email"
                  value={row.email}
                  onChange={(e) => updateInvite(row.id, e.target.value)}
                  placeholder="メールアドレス"
                  className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm outline-none focus:border-sky-400"
                />
                <button
                  onClick={() => removeInviteRow(row.id)}
                  className="rounded-md p-1.5 text-slate-300 hover:bg-slate-100 hover:text-slate-500"
                  aria-label="この行を削除"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
          <button
            onClick={addInviteRow}
            className="mt-2 flex items-center gap-1 text-xs font-medium text-sky-600 hover:text-sky-700"
          >
            <Plus className="h-3.5 w-3.5" /> 招待をもう1人追加
          </button>
        </div>

        <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
          メールアドレスだけで招待できます。作成すると、あなたがこのグループの管理者になります。
        </p>
        {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
        <div className="mt-5 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            キャンセル
          </button>
          <button
            onClick={submit}
            className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-white hover:bg-sky-600"
          >
            作成する
          </button>
        </div>
      </div>
    </div>
  )
}

// ===================================================================
// メンバー選択チップ（月ビュー／タイムライン共通）
// ===================================================================
function MemberChips({
  members,
  activeMembers,
  toggleMember,
}: {
  members: Member[]
  activeMembers: string[]
  toggleMember: (id: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {members.map((m) => {
        const on = activeMembers.includes(m.id)
        return (
          <button
            key={m.id}
            onClick={() => toggleMember(m.id)}
            aria-pressed={on}
            className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm transition ${
              on
                ? "border-slate-300 bg-white text-slate-800 shadow-sm"
                : "border-slate-200 bg-slate-100 text-slate-400"
            }`}
          >
            <span
              className="h-2.5 w-2.5 rounded-full"
              style={{ backgroundColor: on ? m.color : "#cbd5e1" }}
              aria-hidden
            />
            <span className="font-medium">{m.name}</span>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] ${
                on ? "bg-slate-100 text-slate-500" : "bg-slate-200 text-slate-400"
              }`}
            >
              {CALENDAR_LABEL[m.calendar]}
            </span>
          </button>
        )
      })}
    </div>
  )
}

// ===================================================================
// メン���ー選択チップの横に置く「メンバー追加」ボタン。
// 名前かメールアドレスのどちらかだけで、その場でメンバーを追加できる。
// ===================================================================
function AddMemberButton({
  onAdd,
}: {
  onAdd: (email: string) => string | null
}) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState("")
  const [error, setError] = useState("")

  const submit = () => {
    const err = onAdd(email)
    if (err) {
      setError(err)
      return
    }
    setEmail("")
    setError("")
    setOpen(false)
  }

  return (
    <div className="relative inline-block">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1.5 rounded-full border border-dashed border-slate-300 px-3 py-1.5 text-sm text-slate-500 transition hover:border-sky-400 hover:text-sky-600"
      >
        <UserPlus className="h-3.5 w-3.5" /> メンバー追加
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className="absolute left-0 top-full z-50 mt-1.5 w-64 rounded-xl border border-slate-200 bg-white p-3 shadow-lg"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="mb-2 text-[11px] leading-relaxed text-slate-400">メールアドレスを入力してください。</p>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mb-2 w-full rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm outline-none focus:border-sky-400"
              autoFocus
            />
            {error && <p className="mb-2 text-xs text-red-500">{error}</p>}
            <button
              onClick={submit}
              className="w-full rounded-lg bg-sky-500 py-1.5 text-sm font-medium text-white hover:bg-sky-600"
            >
              追加する
            </button>
          </div>
        </>
      )}
    </div>
  )
}

// 指定日・選択メンバーの「営業時間内の空き割合」を返す（0〜1）。busyRatio=1 は終日埋まり。
function computeDayFreeRatio(
  dateKey: string,
  events: EventItem[],
  confirmed: ConfirmedMeeting[],
  blocked: BlockedTime[],
  activeMembers: string[],
): number {
  const intervals: Array<[number, number]> = []
  // 選択中メンバーの予定を営業時間内に切り出して集める
  for (const ev of events) {
    if (dateKeyOf(ev.start) !== dateKey) continue
    if (!activeMembers.includes(ev.memberId)) continue
    const s = Math.max(minutesOf(ev.start), BUSINESS_START_MIN)
    const e = Math.min(minutesOf(ev.end), BUSINESS_END_MIN)
    if (e > s) intervals.push([s, e])
  }
  // メンバーが設定した「会議を入れたくない時間」も埋まりとして扱う（曜日／祝日指定に該当する日だけ）
  for (const b of blocked) {
    if (!activeMembers.includes(b.memberId)) continue
    if (!blockedAppliesOn(b, dateKey)) continue
    const s = Math.max(b.startMin, BUSINESS_START_MIN)
    const e = Math.min(b.endMin, BUSINESS_END_MIN)
    if (e > s) intervals.push([s, e])
  }
  // 確定済み予定も埋まりとして扱う（参加メンバーの誰かが選択中なら反映）
  for (const c of confirmed) {
    if (c.dateKey !== dateKey) continue
    if (!c.participants.some((p) => activeMembers.includes(p))) continue
    const s = Math.max(c.startMin, BUSINESS_START_MIN)
    const e = Math.min(c.startMin + c.durationMin, BUSINESS_END_MIN)
    if (e > s) intervals.push([s, e])
  }
  const merged = mergeIntervals(intervals)
  const busy = merged.reduce((sum, [s, e]) => sum + (e - s), 0)
  const total = BUSINESS_END_MIN - BUSINESS_START_MIN
  return clamp((total - busy) / total, 0, 1)
}

// ===================================================================
// 画面1：月ビュー
// ===================================================================
function MonthView({
  viewMonth,
  setViewMonth,
  events,
  members,
  activeMembers,
  toggleMember,
  confirmed,
  blocked,
  onSelectDate,
  onAddMember,
  external = false,
}: {
  viewMonth: Date
  setViewMonth: (d: Date) => void
  events: EventItem[]
  members: Member[]
  activeMembers: string[]
  toggleMember: (id: string) => void
  confirmed: ConfirmedMeeting[]
  blocked: BlockedTime[]
  onSelectDate: (d: Date) => void
  onAddMember?: (email: string) => string | null
  external?: boolean
}) {
  const year = viewMonth.getFullYear()
  const month0 = viewMonth.getMonth()

  // 月曜始まりの6週分（42セル）を作る
  const cells = useMemo(() => {
    const first = new Date(year, month0, 1)
    // 月曜始まりの先頭オフセット（月=0 ... 日=6）
    const offset = (first.getDay() + 6) % 7
    const start = new Date(year, month0, 1 - offset)
    return Array.from({ length: 42 }, (_, i) => {
      const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
      return d
    })
  }, [year, month0])

  return (
    <main className="min-h-0 flex-1 overflow-y-auto bg-slate-50 text-slate-800">
      <div className="mx-auto max-w-5xl px-4 py-6">
        <header className="mb-5">
          <h1 className="text-lg font-semibold text-slate-900">
            {external ? "予定を入れる" : "予定調整"}
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            {external
              ? "空いている日を選んで、会議枠をドラッグで決めましょう。"
              : "全員が空いている時間を見つけて、会議枠をドラッグで決めましょう。"}
          </p>
        </header>

        {/* メンバー選択エリア（内部モードのみ）。外部の人には内部情報を見せない。 */}
        {external ? (
          <section className="mb-5 rounded-xl border border-slate-200 bg-white p-4 text-[11px] leading-relaxed text-slate-400 shadow-sm">
            埋まっている時間は「予定あり」とだけ表示されます。誰の・何の予定かは表示されません。
          </section>
        ) : (
          <section className="mb-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-xs font-medium text-slate-500">メンバー選択（オンのメンバーで空きを判定）</span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <MemberChips members={members} activeMembers={activeMembers} toggleMember={toggleMember} />
              {onAddMember && <AddMemberButton onAdd={onAddMember} />}
            </div>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
              埋まっている時間は「予定あり」とだけ表示され、誰の・何の予定かは表示されません。
            </p>
          </section>
        )}

        {/* 月ナビ */}
        <div className="mb-3 flex items-center justify-between">
          <button
            onClick={() => setViewMonth(new Date(year, month0 - 1, 1))}
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 shadow-sm hover:bg-slate-50"
          >
            <ChevronLeft className="h-4 w-4" /> 前月
          </button>
          <div className="text-base font-semibold text-slate-900">
            {year}年 {month0 + 1}月
          </div>
          <button
            onClick={() => setViewMonth(new Date(year, month0 + 1, 1))}
            className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 shadow-sm hover:bg-slate-50"
          >
            翌月 <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        {/* カレンダーグリッド */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs font-medium text-slate-500">
            {["月", "火", "水", "木", "金", "土", "日"].map((w) => (
              <div key={w} className="py-2">
                {w}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7">
            {cells.map((d, i) => {
              const inMonth = d.getMonth() === month0
              const key = dateKeyFromDate(d)
              const freeRatio = computeDayFreeRatio(key, events, confirmed, blocked, activeMembers)
              // 選択メンバーが0人なら判定不能として全て空き扱い
              const fullyBusy = activeMembers.length > 0 && freeRatio <= 0
              const clickable = inMonth && !fullyBusy
              return (
                <button
                  key={i}
                  disabled={!clickable}
                  onClick={() => clickable && onSelectDate(d)}
                  className={`flex h-24 flex-col items-start border-b border-r border-slate-100 p-2 text-left transition ${
                    !inMonth
                      ? "bg-slate-50 text-slate-300"
                      : fullyBusy
                        ? "cursor-not-allowed bg-slate-100 text-slate-400"
                        : "bg-white text-slate-700 hover:bg-sky-50"
                  }`}
                >
                  <span className="text-sm font-medium">{d.getDate()}</span>
                  {inMonth && (
                    <div className="mt-auto w-full">
                      {fullyBusy ? (
                        <span className="text-[10px] text-slate-400">終日埋まり</span>
                      ) : activeMembers.length === 0 ? (
                        <span className="text-[10px] text-slate-300">メンバー未選択</span>
                      ) : (
                        <>
                          {/* 空き割合の細いバー */}
                          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                            <div
                              className="h-full rounded-full bg-sky-500"
                              style={{ width: `${Math.round(freeRatio * 100)}%` }}
                            />
                          </div>
                          <span className="mt-1 block text-[10px] text-slate-400">
                            空き {Math.round(freeRatio * 100)}%
                          </span>
                        </>
                      )}
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        </div>

      </div>
    </main>
  )
}

// ===================================================================
// 画面2：1日のタイムラインビュー
// ===================================================================
function DayTimeline({
  date,
  events,
  members,
  activeMembers,
  toggleMember,
  confirmed,
  setConfirmed,
  blocked,
  settings,
  hostName,
  onChangeDate,
  onBack,
  onAddMember,
  external = false,
}: {
  date: Date
  events: EventItem[]
  members: Member[]
  activeMembers: string[]
  toggleMember: (id: string) => void
  confirmed: ConfirmedMeeting[]
  setConfirmed: React.Dispatch<React.SetStateAction<ConfirmedMeeting[]>>
  blocked: BlockedTime[]
  settings: MeetingSettings
  hostName: string
  onChangeDate: (d: Date) => void
  onBack: () => void
  onAddMember?: (email: string) => string | null
  external?: boolean
}) {
  const dateKey = dateKeyFromDate(date)
  // 外部モードでは開催形式の制限に沿った既定形式を使う
  const defaultFormat = external ? defaultFormatOf(settings.allowedFormats) : "online"
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const slotRef = useRef<HTMLDivElement | null>(null)

  // 管理者が所要時間を固定している場合、外部の人は所要時間を変更できない
  const lockedDuration = external && settings.fixedDurationMin != null
  // 会議枠（同時に1つだけ）
  const [box, setBox] = useState<MeetingBox | null>(null)
  // 所要時間セレクタの値（固定時は固定値で初期化）
  const [durationMin, setDurationMin] = useState(lockedDuration ? settings.fixedDurationMin! : 60)
  // 詳細モーダルの開閉
  const [modalOpen, setModalOpen] = useState(false)

  // ドラッグ状態は再描画に依存させたくないため ref で保持する
  const dragRef = useRef<
    | null
    | {
        type: "move" | "resize"
        startClientY: number
        origStart: number
        origDuration: number
        lastValidStart: number
        lastValidDuration: number
        origScrollTop: number
        lastClientY: number
      }
  >(null)
  // 端に近づいたときの自動スクロール用（requestAnimationFrame のID）
  const autoScrollRef = useRef<number | null>(null)


  // 初期スクロール位置を 8:00 付近に合わせる
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 8 * 60 - 40
  }, [dateKey])

  // 日が変わったら会議枠は破棄する
  useEffect(() => {
    setBox(null)
  }, [dateKey])

  // アンマウント時に自動スクロールを止める
  useEffect(() => {
    return () => {
      if (autoScrollRef.current != null) cancelAnimationFrame(autoScrollRef.current)
    }
  }, [])

  // --- この日の「埋まり区間」を計算する ---
  // ルール：選択中メンバーのうち1人でも予定（または会議NG時間）があれば埋まり。
  // プライバシー保護のため、誰の・何の予定か��持たず、匿名の区間だけを扱う。
  // ・privacyMerged … メンバーの予定＋NG時間を匿名化して結合した区間（グレー帯として表示）
  // ・busyMerged    … 上記に確定済み予定も加えた、クリック／重なり判定用の全埋まり区間
  const { privacyMerged, busyMerged, confirmedToday } = useMemo(() => {
    const privacy: Array<[number, number]> = []
    // メンバーの既存予定（内容は捨て、時間帯だけ集める）
    for (const ev of events) {
      if (dateKeyOf(ev.start) !== dateKey) continue
      if (!activeMembers.includes(ev.memberId)) continue
      privacy.push([minutesOf(ev.start), minutesOf(ev.end)])
    }
    // メンバーが設定した「会議を入れたくない時間」（曜日／祝日指定に該当する日だけ）
    for (const b of blocked) {
      if (!activeMembers.includes(b.memberId)) continue
      if (!blockedAppliesOn(b, dateKey)) continue
      privacy.push([b.startMin, b.endMin])
    }
    const privacyMerged = mergeIntervals(privacy)

    // この日の確定済み予定（自分たちで入れた会議なので内容表示は許可）
    const confirmedToday = confirmed.filter((c) => c.dateKey === dateKey)
    const busyMerged = mergeIntervals([
      ...privacy,
      ...confirmedToday.map((c) => [c.startMin, c.startMin + c.durationMin] as [number, number]),
    ])
    return { privacyMerged, busyMerged, confirmedToday }
  }, [events, confirmed, blocked, dateKey, activeMembers])

  // 指定区間が埋まり区間と重なるか
  const overlapsBusy = (start: number, end: number) =>
    busyMerged.some(([s, e]) => start < e && end > s)

  // 開始位置から次の埋まり（または一日の終わり）までの空き分数
  const freeFromStart = (start: number) => {
    let limit = 24 * 60
    for (const [s] of busyMerged) {
      if (s >= start && s < limit) limit = s
    }
    return limit - start
  }

  // クリックされた Y 座標を「0:00からの分」に変換する
  const pointerToMinutes = (clientY: number) => {
    const rect = slotRef.current!.getBoundingClientRect()
    return (clientY - rect.top) / PX_PER_MIN
  }

  // 空き帯を押した瞬間 → 会議枠を出現させ、そのまま移動ドラッグを開始する
  const handleSlotPointerDown = (e: React.PointerEvent) => {
    if (!slotRef.current) return
    const clickedMin = pointerToMinutes(e.clientY)
    if (clickedMin < 0 || clickedMin > 24 * 60) return
    const start = clamp(snap(clickedMin), 0, 24 * 60 - SNAP_MIN)
    // グレー帯（埋まり）の上を押しても何も起こさない
    if (busyMerged.some(([s, ee]) => clickedMin >= s && clickedMin < ee)) return
    // 選んだ所要時間が次の埋まりに食い込む場合は、空きに収まる長さへ丸める
    const fit = Math.max(SNAP_MIN, Math.min(durationMin, freeFromStart(start)))
    // 押した瞬間に青枠を表示
    setBox({
      startMin: start,
      durationMin: fit,
      invalid: false,
      title: "",
      saved: false,
      format: defaultFormat,
      location: "",
      participants: external ? [] : [...activeMembers],
      message: "",
      email: "",
    })
    // 続けて指を動かせば枠を移動できるよう、この場でドラッグを開始する
    try {
      ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    } catch {}
    dragRef.current = {
      type: "move",
      startClientY: e.clientY,
      origStart: start,
      origDuration: fit,
      lastValidStart: start,
      lastValidDuration: fit,
      origScrollTop: scrollRef.current?.scrollTop ?? 0,
      lastClientY: e.clientY,
    }
  }

  // 押したまま動かすと枠が移動する
  const handleSlotPointerMove = (e: React.PointerEvent) => {
    onDragMove(e)
  }

  // 離したら詳細設定画面を開く（移動の有無にかかわらず）
  const handleSlotPointerUp = (e: React.PointerEvent) => {
    if (!dragRef.current) return
    endDrag(e)
    setModalOpen(true)
  }

  // ポインタが奪われたらドラッグだけ終了（詳細は開かない）
  const handleSlotPointerCancel = (e: React.PointerEvent) => {
    if (dragRef.current) endDrag(e)
  }

  // --- ドラッグ（移動／リサイズ）---
  const beginDrag = (e: React.PointerEvent, type: "move" | "resize") => {
    if (!box) return
    // 所要時間が固定されている場合はリサイズ不可
    if (type === "resize" && lockedDuration) return
    e.stopPropagation()
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    dragRef.current = {
      type,
      startClientY: e.clientY,
      origStart: box.startMin,
      origDuration: box.durationMin,
      lastValidStart: box.startMin,
      lastValidDuration: box.durationMin,
      origScrollTop: scrollRef.current?.scrollTop ?? 0,
      lastClientY: e.clientY,
    }
  }

  // ポインタ位置（clientY）とスクロール量から枠を更新する。
  // 自動スクロールで scrollTop が変わっても枠が追従するよう、開始時からのスクロール差分を加味する。
  const applyDrag = (clientY: number) => {
    const drag = dragRef.current
    if (!drag) return
    setBox((prev) => {
      if (!prev) return prev
      const scrollDelta = (scrollRef.current?.scrollTop ?? 0) - drag.origScrollTop
      const deltaMin = (clientY - drag.startClientY + scrollDelta) / PX_PER_MIN

      if (drag.type === "move") {
        let newStart = snap(drag.origStart + deltaMin)
        newStart = clamp(newStart, 0, 24 * 60 - prev.durationMin)
        const invalid = overlapsBusy(newStart, newStart + prev.durationMin)
        if (!invalid) drag.lastValidStart = newStart // 最後の有効位置を覚えておく（ドロップ時の戻し先）
        return { ...prev, startMin: newStart, invalid }
      } else {
        let newDuration = snap(drag.origDuration + deltaMin)
        newDuration = Math.max(SNAP_MIN, newDuration)
        newDuration = Math.min(newDuration, 24 * 60 - prev.startMin)
        const invalid = overlapsBusy(prev.startMin, prev.startMin + newDuration)
        if (!invalid) drag.lastValidDuration = newDuration
        if (!invalid && DURATION_OPTIONS.includes(newDuration)) setDurationMin(newDuration)
        return { ...prev, durationMin: newDuration, invalid }
      }
    })
  }

  // ドラッグ中にポインタがスクロール領域の上下端に近づいたら自動スクロールする
  const updateAutoScroll = (clientY: number) => {
    const el = scrollRef.current
    if (!el) return
    const rect = el.getBoundingClientRect()
    const EDGE = 48 // 端から何pxで発動するか
    const MAX_SPEED = 14 // 1フレームの最大スクロール量(px)
    let velocity = 0
    if (clientY < rect.top + EDGE) {
      velocity = -MAX_SPEED * Math.min(1, (rect.top + EDGE - clientY) / EDGE)
    } else if (clientY > rect.bottom - EDGE) {
      velocity = MAX_SPEED * Math.min(1, (clientY - (rect.bottom - EDGE)) / EDGE)
    }

    if (velocity === 0) {
      stopAutoScroll()
      return
    }
    if (autoScrollRef.current != null) return // すでに動作中
    const step = () => {
      const drag = dragRef.current
      const node = scrollRef.current
      if (!drag || !node) {
        autoScrollRef.current = null
        return
      }
      const before = node.scrollTop
      node.scrollTop = clamp(node.scrollTop + velocity, 0, node.scrollHeight - node.clientHeight)
      // スクロールが変化したぶんだけ枠位置も更新
      if (node.scrollTop !== before) applyDrag(drag.lastClientY)
      // 端に張り付いたら停止
      if (node.scrollTop === before) {
        autoScrollRef.current = null
        return
      }
      autoScrollRef.current = requestAnimationFrame(step)
    }
    autoScrollRef.current = requestAnimationFrame(step)
  }

  const stopAutoScroll = () => {
    if (autoScrollRef.current != null) {
      cancelAnimationFrame(autoScrollRef.current)
      autoScrollRef.current = null
    }
  }

  const onDragMove = (e: React.PointerEvent) => {
    const drag = dragRef.current
    if (!drag || !box) return
    drag.lastClientY = e.clientY
    applyDrag(e.clientY)
    updateAutoScroll(e.clientY)
  }

  const endDrag = (e: React.PointerEvent) => {
    const drag = dragRef.current
    stopAutoScroll()
    if (!drag || !box) return
    // 無効な位置でドロップした場合は直前の有効位置／長さに戻す
    if (box.invalid) {
      setBox({
        ...box,
        startMin: drag.lastValidStart,
        durationMin: drag.type === "resize" ? drag.lastValidDuration : box.durationMin,
        invalid: false,
      })
    }
    dragRef.current = null
    try {
      ;(e.target as HTMLElement).releasePointerCapture(e.pointerId)
    } catch {}
  }

  // 所要時間セレクタ変更 → 開始を維持したまま高さを追従
  const handleDurationChange = (value: number) => {
    setDurationMin(value)
    if (box) {
      const newEnd = box.startMin + value
      const invalid = newEnd > 24 * 60 || overlapsBusy(box.startMin, newEnd)
      setBox({ ...box, durationMin: value, invalid })
    }
  }

  // 詳細設定モーダルの時刻入力（1分単位）から開始時刻を変更する。長さは維持する。
  const handlePreciseStartChange = (newStartRaw: number) => {
    if (!box) return
    const newStart = clamp(newStartRaw, 0, 24 * 60 - box.durationMin)
    const invalid = overlapsBusy(newStart, newStart + box.durationMin)
    setBox({ ...box, startMin: newStart, invalid })
  }

  // 詳細設定モーダルの時刻入力（1分単位）から終了時刻（＝所要時間）を変更する。開始は維持する。
  const handlePreciseDurationChange = (newDurationRaw: number) => {
    if (!box) return
    const newDuration = clamp(newDurationRaw, 1, 24 * 60 - box.startMin)
    const invalid = overlapsBusy(box.startMin, box.startMin + newDuration)
    setBox({ ...box, durationMin: newDuration, invalid })
    if (DURATION_OPTIONS.includes(newDuration)) setDurationMin(newDuration)
  }

  const goPrevDay = () => onChangeDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 1))
  const goNextDay = () => onChangeDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1))

  // この日時で確定 → 一覧へ追加し、以後その時間帯を埋まり扱いにする。
  // 開催形式がオンラインなら、設定された発行元アカウントの Google Meet を自動発���する。
  // モーダルの編集内容は data で直接受け取る（setBox の非同期反映待ちによる取りこぼしを防ぐ）。
  const handleConfirm = (data?: Partial<MeetingBox>) => {
    if (!box || box.invalid) return
    const final = { ...box, ...data }
    const isOnline = final.format === "online"
    // 発行元は会員／外部いずれのアカウントでもよいので、id をそのまま保存する
    const meetUrl = isOnline ? generateMeetUrl() : undefined
    setConfirmed((prev) => [
      ...prev,
      {
        id: `c${Date.now()}`,
        dateKey,
        startMin: final.startMin,
        durationMin: final.durationMin,
        title: final.title,
        format: final.format,
        // オンラインは自動発行した Meet URL を場所として使う
        location: isOnline ? (meetUrl ?? "") : final.location,
        participants: final.participants,
        message: final.message,
        meetUrl,
        hostAccountId: isOnline ? settings.hostAccountId : undefined,
        requesterEmail: external ? final.email?.trim() : undefined,
      },
    ])
    setBox(null)
    setModalOpen(false)
  }

  const boxEnd = box ? box.startMin + box.durationMin : 0

  return (
    <main className="min-h-screen bg-slate-50 text-slate-800">
      <div className="mx-auto max-w-4xl px-3 py-3 sm:px-4 sm:py-6">
        {/* ヘッダー */}
        <header className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={onBack}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 shadow-sm hover:bg-slate-50 sm:text-sm"
            >
              月ビューへ戻る
            </button>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              onClick={goPrevDay}
              aria-label="前日"
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 shadow-sm hover:bg-slate-50 sm:text-sm"
            >
              <ChevronLeft className="h-4 w-4" /> <span className="hidden sm:inline">前日</span>
            </button>
            <div className="min-w-28 text-center text-sm font-semibold text-slate-900 sm:min-w-40 sm:text-base">
              {date.getMonth() + 1}月{date.getDate()}日（{JP_WEEK[date.getDay()]}）
            </div>
            <button
              onClick={goNextDay}
              aria-label="翌日"
              className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 shadow-sm hover:bg-slate-50 sm:text-sm"
            >
              <span className="hidden sm:inline">翌日</span> <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* メンバー選択（内部モードのみ）。外部の人には凡例のみ表示する。 */}
        <section className="mb-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
          {!external && (
            <>
              <div className="mb-1.5 text-[11px] font-medium text-slate-500">メンバー選択（オンのメンバーで埋まり判定）</div>
              <div className="flex flex-wrap items-center gap-1.5">
                <MemberChips members={members} activeMembers={activeMembers} toggleMember={toggleMember} />
                {onAddMember && <AddMemberButton onAdd={onAddMember} />}
              </div>
            </>
          )}
          <div
            className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-400 ${external ? "" : "mt-2"}`}
          >
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm bg-slate-200" aria-hidden /> 予定あり（誰の予定かは非表示）
            </span>
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-4 rounded-sm border-l-4 border-emerald-500 bg-emerald-100" aria-hidden /> 確定済みの会議
            </span>
          </div>
        </section>

        {/* 所要時間セレクタ */}
        <section className="mb-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
          <div className="flex items-center gap-2">
            <label className="flex-shrink-0 text-xs font-medium text-slate-600">所要時間</label>
            {lockedDuration ? (
              <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                {durationLabelShort(durationMin)}（固定）
              </span>
            ) : (
              <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
                {DURATION_OPTIONS.map((opt) => (
                  <button
                    key={opt}
                    onClick={() => handleDurationChange(opt)}
                    className={`flex-shrink-0 rounded-md border px-2 py-0.5 text-xs transition ${
                      durationMin === opt
                        ? "border-sky-500 bg-sky-500 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {durationLabelShort(opt)}
                  </button>
                ))}
              </div>
            )}
          </div>
          <p className="mt-1.5 text-[10px] text-slate-400">空き帯を押すと会議枠が出現し、そのままドラッグで移動、指を離すと詳細設定が開きます。</p>
        </section>

        {/* タイムライン本体 */}
        <div
          ref={scrollRef}
          className="relative max-h-[72vh] min-h-[380px] overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-sm sm:max-h-[640px]"
        >
          <div className="flex">
            {/* 時刻目盛り */}
            <div className="w-16 flex-shrink-0 border-r border-slate-100 bg-slate-50">
              {Array.from({ length: 24 }, (_, h) => (
                <div key={h} className="relative" style={{ height: 60 * PX_PER_MIN }}>
                  <span className="absolute -top-2 right-2 text-[11px] text-slate-400">{pad(h)}:00</span>
                </div>
              ))}
            </div>

            {/* スロット領域 */}
            <div
              ref={slotRef}
              onPointerDown={handleSlotPointerDown}
              onPointerMove={handleSlotPointerMove}
              onPointerUp={handleSlotPointerUp}
              onPointerCancel={handleSlotPointerCancel}
              className="relative flex-1 cursor-pointer touch-none select-none"
              style={{ height: 24 * 60 * PX_PER_MIN }}
            >
              {/* 1時間ごとの補助線 */}
              {Array.from({ length: 24 }, (_, h) => (
                <div
                  key={h}
                  className="absolute left-0 right-0 border-t border-slate-100"
                  style={{ top: h * 60 * PX_PER_MIN }}
                />
              ))}

              {/* 埋まり区間（匿名のグレー帯・クリック不可）。誰の・何の予定かは一切表示しない。
                  pointer-events-none で下のクリックを妨げない */}
              {privacyMerged.map(([s, e], i) => (
                <div
                  key={`busy-${i}`}
                  className="pointer-events-none absolute left-0 right-0 flex items-start bg-slate-200/70 px-2 py-0.5"
                  style={{ top: s * PX_PER_MIN, height: (e - s) * PX_PER_MIN }}
                >
                  {e - s >= 24 && <span className="text-[10px] font-medium text-slate-500">予定あり</span>}
                </div>
              ))}

              {/* 確定済み予定。内部（ログイン済みメンバー）には会議名を表示するが、
                  外部の予約者には他の人の予定の内容が分からないよう匿名化する。 */}
              {confirmedToday.map((c, i) => (
                <div
                  key={`confirmed-${i}`}
                  className="pointer-events-none absolute left-0 right-0 overflow-hidden border-l-4 border-emerald-500 bg-emerald-100/80 px-2 py-0.5"
                  style={{ top: c.startMin * PX_PER_MIN, height: c.durationMin * PX_PER_MIN }}
                >
                  <div className="truncate text-[11px] font-medium text-emerald-700">
                    ✓ {external ? "確定済みの会議" : c.title || "確定済みの会議"}
                  </div>
                  <div className="truncate text-[10px] text-emerald-600">
                    {formatMinutes(c.startMin)}–{formatMinutes(c.startMin + c.durationMin)}
                  </div>
                </div>
              ))}

              {/* 会議枠（角丸・ドラッグ可能） */}
              {box && (
                <div
                  onPointerDown={(e) => beginDrag(e, "move")}
                  onPointerMove={onDragMove}
                  onPointerUp={(e) => {
                    // 既存の枠をドラッグ／タップして離したら詳細を開く
                    endDrag(e)
                    setModalOpen(true)
                  }}
                  className={`absolute z-10 flex touch-none select-none flex-col rounded-xl border-2 px-2 py-1 shadow-md transition-colors ${
                    box.invalid
                      ? "border-red-400 bg-red-100/90"
                      : "border-sky-500 bg-sky-100/90 hover:bg-sky-100"
                  }`}
                  style={{
                    top: box.startMin * PX_PER_MIN,
                    height: box.durationMin * PX_PER_MIN,
                    left: 8,
                    right: 8,
                    cursor: "grab",
                  }}
                >
                  <div className={`text-xs font-semibold ${box.invalid ? "text-red-600" : "text-sky-700"}`}>
                    {formatMinutes(box.startMin)}–{formatMinutes(boxEnd)}
                  </div>
                  {box.saved && box.title && (
                    <div className="truncate text-[11px] text-slate-600">{box.title}</div>
                  )}
                  {box.invalid && <div className="text-[10px] text-red-500">この位置には置けません</div>}

                  {/* 下端リサイズハンドル（所要時間固定時は非表示） */}
                  {!lockedDuration && (
                    <div
                      onPointerDown={(e) => beginDrag(e, "resize")}
                      onPointerMove={onDragMove}
                      onPointerUp={(e) => {
                        // リサイズ後は詳細を開かない
                        e.stopPropagation()
                        endDrag(e)
                      }}
                      className="absolute bottom-0 left-0 right-0 flex h-3 cursor-ns-resize items-center justify-center"
                    >
                      <div className="h-1 w-8 rounded-full bg-sky-400" />
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* 会議枠の操作パネル */}
        {box && (
          <div className="mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-sm">
              <span className="text-slate-500">選択中：</span>
              <span className="font-medium text-slate-800">
                {date.getMonth() + 1}月{date.getDate()}日（{JP_WEEK[date.getDay()]}） {formatMinutes(box.startMin)}–
                {formatMinutes(boxEnd)}
              </span>
            </div>
            {external && !(box.saved && box.email.trim()) && (
              <p className="w-full text-xs text-amber-600">
                「詳細設定」で名前とメールアドレスを入力してから確定してください。
              </p>
            )}
            <div className="ml-auto flex gap-2">
              <button
                onClick={() => setModalOpen(true)}
                className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-600 hover:bg-slate-50"
              >
                詳細設定
              </button>
              <button
                onClick={() => handleConfirm()}
                disabled={box.invalid || (external && !(box.saved && box.email.trim()))}
                className="rounded-lg bg-sky-500 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-600 disabled:cursor-not-allowed disabled:bg-slate-300"
              >
                この日時で確定
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 確定済みの会議一覧（内部モードのみ。メンバーはここから直接キャンセルできる） */}
      {!external && confirmedToday.length > 0 && (
        <div className="mx-auto mt-6 w-full max-w-3xl px-2">
          <h2 className="mb-2 text-sm font-semibold text-slate-800">この日の確定済みの会議</h2>
          <ul className="space-y-2">
            {confirmedToday
              .slice()
              .sort((a, b) => a.startMin - b.startMin)
              .map((c) => (
                <li
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm shadow-sm"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span className="font-medium text-slate-800">{c.title || "（無題）"}</span>
                    <span className="text-slate-500">
                      {formatMinutes(c.startMin)}–{formatMinutes(c.startMin + c.durationMin)}
                    </span>
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                      {c.format === "online" ? "オンライン" : "対面"}
                    </span>
                    <span className="text-xs text-slate-400">
                      {c.participants
                        .map((p) => members.find((mm) => mm.id === p)?.name)
                        .filter(Boolean)
                        .join("、")}
                    </span>
                    {c.requesterEmail && (
                      <span className="rounded bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-600">
                        外部：{c.requesterEmail}
                      </span>
                    )}
                  </div>
                  <button
                    onClick={() => setConfirmed((prev) => prev.filter((cc) => cc.id !== c.id))}
                    className="flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-600 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> キャンセル
                  </button>
                </li>
              ))}
          </ul>
        </div>
      )}

      {/* 詳細設定モーダル */}
      {modalOpen && box && (
        <DetailModal
          box={box}
          members={members}
          activeMembers={activeMembers}
          external={external}
          allowedFormats={settings.allowedFormats}
            hostName={hostName}
          headerLabel={`${date.getMonth() + 1}月${date.getDate()}日(${JP_WEEK[date.getDay()]})`}
          lockedDuration={lockedDuration}
          onChangeStart={handlePreciseStartChange}
          onChangeDuration={handlePreciseDurationChange}
          onConfirm={handleConfirm}
          onClose={() => {
            setModalOpen(false)
            // ×やキャンセルで閉じたら、未保存の作成中の青枠も消す
            if (!box.saved) setBox(null)
          }}
        />
      )}
    </main>
  )
}

// ===================================================================
// 詳細設定モーダル
// ===================================================================
function DetailModal({
  box,
  members,
  activeMembers,
  external,
  allowedFormats,
  hostName,
  headerLabel,
  lockedDuration,
  onChangeStart,
  onChangeDuration,
  onConfirm,
  onClose,
}: {
  box: MeetingBox
  members: Member[]
  activeMembers: string[]
  external: boolean
  allowedFormats: MeetingSettings["allowedFormats"]
  hostName: string
  headerLabel: string
  lockedDuration: boolean
  onChangeStart: (min: number) => void
  onChangeDuration: (min: number) => void
  onConfirm: (data: Partial<MeetingBox>) => void
  onClose: () => void
}) {
  // 外部モードでは開催形式の選択肢を制限する
  const showOnline = !external || allowedFormats !== "offline"
  const showOffline = !external || allowedFormats !== "online"
  const formatLocked = external && allowedFormats !== "both"

  // モーダル内はローカル state で編集し、保存時にのみ親へ反映する
  const [title, setTitle] = useState(box.title)
  const [email, setEmail] = useState(box.email)
  const [format, setFormat] = useState<"online" | "offline">(box.format)
  const [location, setLocation] = useState(box.location)
  const [participants, setParticipants] = useState<string[]>(box.participants)
  const [message, setMessage] = useState(box.message)
  const [touched, setTouched] = useState(false)

  const toggleParticipant = (id: string) => {
    setParticipants((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  // 外部モード���は入力が「名前」なので、会議タイトルは名前を含めた面談名に組み立てる。
  // 内部モードはタイトルをそのまま使う。
  const composedTitle = external ? (title.trim() ? `${title.trim()}さん 面談` : "面談") : title

  // 外部の人は、名前とメールアドレスの入力を必須にする。
  const emailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
  const nameError = external && touched && !title.trim() ? "名前を入力してください。" : ""
  const emailError = external && touched && !emailValid ? "正しいメールアドレスを入力してください。" : ""
  const canSubmit = !external || (title.trim().length > 0 && emailValid)

  const confirmHere = () => {
    if (!canSubmit) {
      setTouched(true)
      return
    }
    // 編集内容を確定処理へ直接渡す（枠へ保存 �� 確定の順だと setState の反映待ちで取りこ��す）
    onConfirm({ title: composedTitle, email, format, location, participants, message })
  }

  // "HH:MM" 文字列 ⇔ 0:00からの分 の相互変換（<input type="time"> 用）
  const minutesToTimeInput = (min: number) => formatMinutes(clamp(min, 0, 24 * 60 - 1))
  const parseTimeInput = (value: string) => {
    const [h, m] = value.split(":").map(Number)
    return h * 60 + m
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">会議の詳細設定</h3>
            {/* 確定される日時を常時表示 */}
            <p className="mt-1 text-sm font-medium text-sky-600">
              {headerLabel} {formatMinutes(box.startMin)}–{formatMinutes(box.startMin + box.durationMin)}
            </p>
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="閉じる">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4">
          {/* 時刻を分単位で細かく指定できる入力欄 */}
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">時刻を細かく指定</label>
            <div className="flex items-center gap-2">
              <input
                type="time"
                step={60}
                value={minutesToTimeInput(box.startMin)}
                onChange={(e) => onChangeStart(parseTimeInput(e.target.value))}
                className={`rounded-lg border px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-sky-400 ${
                  box.invalid ? "border-red-300" : "border-slate-200"
                }`}
              />
              <span className="text-sm text-slate-400">〜</span>
              {lockedDuration ? (
                <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-sm text-slate-500">
                  {formatMinutes(box.startMin + box.durationMin)}（所要時間固定）
                </span>
              ) : (
                <input
                  type="time"
                  step={60}
                  value={minutesToTimeInput(box.startMin + box.durationMin)}
                  onChange={(e) => onChangeDuration(parseTimeInput(e.target.value) - box.startMin)}
                  className={`rounded-lg border px-2.5 py-1.5 text-sm text-slate-800 outline-none focus:border-sky-400 ${
                    box.invalid ? "border-red-300" : "border-slate-200"
                  }`}
                />
              )}
            </div>
            {box.invalid && (
              <p className="mt-1 text-[11px] text-red-500">
                その時間帯は既に埋まっています。別の時間を指定してください。
              </p>
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">{external ? "名前" : "タイトル"}</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={external ? "例：山田 太郎" : "例：新機能キックオフ"}
              className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400 ${
                nameError ? "border-red-300" : "border-slate-200"
              }`}
            />
            {nameError && <p className="mt-1 text-[11px] text-red-500">{nameError}</p>}
            {/* 外部の人には、入力名から生成される面談名をプレビュー表示する */}
            {external && !nameError && (
              <p className="mt-1 text-[11px] text-slate-400">
                面談名：{title.trim() ? `${title.trim()}さん 面談` : "面談"}
              </p>
            )}
          </div>

          {/* メールアドレス：外部の人は必須。連絡先として確定済み予定に保存される。 */}
          {external && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">メールアドレス</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className={`w-full rounded-lg border px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400 ${
                  emailError ? "border-red-300" : "border-slate-200"
                }`}
              />
              {emailError ? (
                <p className="mt-1 text-[11px] text-red-500">{emailError}</p>
              ) : (
                <p className="mt-1 text-[11px] text-slate-400">確認のご連絡に使用します。</p>
              )}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">開催形式</label>
            {formatLocked ? (
              // 管理者が形式を制限している場合は選択させず固定表示
              <div className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-600">
                {allowedFormats === "online" ? "オンライン（固定）" : "対面（固定）"}
              </div>
            ) : (
              <div className="flex gap-4 text-sm text-slate-700">
                {showOnline && (
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="format"
                      checked={format === "online"}
                      onChange={() => setFormat("online")}
                    />
                    オンライン
                  </label>
                )}
                {showOffline && (
                  <label className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="format"
                      checked={format === "offline"}
                      onChange={() => setFormat("offline")}
                    />
                    対面
                  </label>
                )}
              </div>
            )}
          </div>

          {/* オンライン：Meet 自動発行の案内。対面：内部モードのみ場所入力を表示 */}
          {format === "online" ? (
            <div className="rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-xs text-sky-700">
              <span className="flex items-center gap-1.5 font-medium">
                <Video className="h-3.5 w-3.5" /> Google Meet を自動発行
              </span>
              <p className="mt-1 text-sky-600">
                確定すると{hostName && hostName !== "―" ? `「${hostName}」` : ""}の Google Meet リンクが発行されま���。
              </p>
            </div>
          ) : (
            !external && (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-500">場所</label>
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="例：本社 会議室A"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400"
                />
              </div>
            )
          )}

          {/* 参加メンバー：内部モードのみ。外部の人は選べない。 */}
          {!external && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-500">参加メンバー</label>
              <div className="flex flex-col gap-2">
                {members
                  .filter((m) => activeMembers.includes(m.id))
                  .map((m) => (
                    <label key={m.id} className="flex items-center gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={participants.includes(m.id)}
                        onChange={() => toggleParticipant(m.id)}
                      />
                      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.color }} aria-hidden />
                      {m.name}
                    </label>
                  ))}
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-500">メッセージ</label>
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={3}
              placeholder="参加者へのメッセージ"
              className="w-full resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-sky-400"
            />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
          >
            キャンセル
          </button>
          <button
            onClick={confirmHere}
            disabled={box.invalid}
            className="rounded-lg bg-sky-500 px-4 py-2 text-sm font-medium text-white hover:bg-sky-600 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            この日時で確定
          </button>
        </div>
      </div>
    </div>
  )
}

// ===================================================================
// 共通設定モーダル（ヘッダーの「設定」ボタンから開く）
// いまは「会議NG時間」の設定を持つ。今後の一般設定もここに追加していく。
// 各メンバーが毎日単位でNG時間帯を追加・削除でき、埋まり判定に合算される。
// ===================================================================
function SettingsModal({
  members,
  blocked,
  setBlocked,
  onClose,
}: {
  members: Member[]
  blocked: BlockedTime[]
  setBlocked: React.Dispatch<React.SetStateAction<BlockedTime[]>>
  onClose: () => void
}) {
  // ���加フォーム：対象メンバー・種別・曜日・開始・終了
  const [memberId, setMemberId] = useState<string>(members[0]?.id ?? "")
  const [scopeKind, setScopeKind] = useState<"weekday" | "holiday">("weekday")
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]) // 既定は平日
  const [startMin, setStartMin] = useState(12 * 60)
  const [endMin, setEndMin] = useState(13 * 60)
  const [error, setError] = useState("")

  const toggleWeekday = (d: number) =>
    setWeekdays((prev) => (prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b)))

  const addBlocked = () => {
    // 終了は開始より後でなけれ��ならない（0分の帯や逆転を弾く）
    if (endMin <= startMin) {
      setError("終了は開始より後の時刻にしてください。")
      return
    }
    // 曜日指定のときは最低1曜日必要
    if (scopeKind === "weekday" && weekdays.length === 0) {
      setError("曜日を1つ以上選択してください。")
      return
    }
    setError("")
    const scope: BlockedScope = scopeKind === "holiday" ? { kind: "holiday" } : { kind: "weekday", days: weekdays }
    setBlocked((prev) => [...prev, { id: `b${Date.now()}`, memberId, startMin, endMin, scope }])
  }

  const removeBlocked = (id: string) => setBlocked((prev) => prev.filter((b) => b.id !== id))

  // NG時間の適用範囲を短いラベルにする（例：「月・水・金」「毎日」「祝日」）
  const scopeLabel = (scope: BlockedScope) => {
    if (scope.kind === "holiday") return "祝日"
    if (scope.days.length === 7) return "毎日"
    return scope.days
      .slice()
      .sort((a, b) => a - b)
      .map((d) => JP_WEEK[d])
      .join("・")
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-start justify-between">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-sky-500" />
            <h3 className="text-sm font-semibold text-slate-900">設定</h3>
          </div>
          <button onClick={onClose} className="rounded-md p-1 text-slate-400 hover:bg-slate-100" aria-label="閉じる">
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* 会議NG時間セクション */}
        <div className="mb-3">
          <h4 className="text-sm font-semibold text-slate-800">会議NG時間</h4>
          <p className="mt-1 text-xs text-slate-500">
            メンバーごとに避けたい時間帯を設定します。曜日指定と祝日指定で分けられ、該当する日の空き判定で「予定あり」として扱われます。
          </p>
        </div>

        {/* 追加フォーム */}
        <div className="mb-4 rounded-xl border border-slate-200 bg-slate-50 p-3">
          {/* 種別：曜日指定 / 祝日指定 */}
          <div className="mb-3">
            <label className="mb-1 block text-[11px] font-medium text-slate-500">種別</label>
            <div className="flex gap-1.5">
              {(
                [
                  { v: "weekday", label: "曜日指定" },
                  { v: "holiday", label: "祝日指定" },
                ] as const
              ).map((o) => (
                <button
                  key={o.v}
                  onClick={() => setScopeKind(o.v)}
                  className={`rounded-lg border px-3 py-1.5 text-sm transition ${
                    scopeKind === o.v
                      ? "border-sky-500 bg-sky-500 text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>

          {/* 曜日選択（曜日指定のときのみ） */}
          {scopeKind === "weekday" && (
            <div className="mb-3">
              <label className="mb-1 block text-[11px] font-medium text-slate-500">曜日</label>
              <div className="flex flex-wrap gap-1">
                {JP_WEEK.map((label, d) => (
                  <button
                    key={d}
                    onClick={() => toggleWeekday(d)}
                    className={`h-8 w-8 rounded-lg border text-sm transition ${
                      weekdays.includes(d)
                        ? "border-sky-500 bg-sky-500 text-white"
                        : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-end gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">メンバー</label>
              <select
                value={memberId}
                onChange={(e) => setMemberId(e.target.value)}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-sky-400"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">開始</label>
              <select
                value={startMin}
                onChange={(e) => setStartMin(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-sky-400"
              >
                {TIME_CHOICES.map((t) => (
                  <option key={t} value={t}>
                    {formatMinutes(t)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">終了</label>
              <select
                value={endMin}
                onChange={(e) => setEndMin(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-800 outline-none focus:border-sky-400"
              >
                {TIME_CHOICES.map((t) => (
                  <option key={t} value={t}>
                    {formatMinutes(t)}
                  </option>
                ))}
              </select>
            </div>
            <button
              onClick={addBlocked}
              className="flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-2 text-sm font-medium text-white hover:bg-sky-600"
            >
              <Plus className="h-4 w-4" /> 追加
            </button>
          </div>
          {error && <p className="mt-2 text-xs text-red-500">{error}</p>}
        </div>

        {/* メンバーごとの一覧 */}
        <div className="space-y-3">
          {members.map((m) => {
            const items = blocked.filter((b) => b.memberId === m.id).sort((a, b) => a.startMin - b.startMin)
            return (
              <div key={m.id} className="rounded-xl border border-slate-200 p-3">
                <div className="mb-2 flex items-center gap-2 text-sm font-medium text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: m.color }} aria-hidden />
                  {m.name}
                </div>
                {items.length === 0 ? (
                  <p className="text-xs text-slate-400">設定なし</p>
                ) : (
                  <ul className="flex flex-wrap gap-2">
                    {items.map((b) => (
                      <li
                        key={b.id}
                        className="flex items-center gap-1.5 rounded-full bg-slate-100 py-1 pl-3 pr-1.5 text-xs text-slate-600"
                      >
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] font-medium ${
                            b.scope.kind === "holiday" ? "bg-rose-100 text-rose-600" : "bg-sky-100 text-sky-600"
                          }`}
                        >
                          {scopeLabel(b.scope)}
                        </span>
                        {formatMinutes(b.startMin)}–{formatMinutes(b.endMin)}
                        <button
                          onClick={() => removeBlocked(b.id)}
                          className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-600"
                          aria-label="削除"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )
          })}
        </div>

        <div className="mt-5 flex justify-end">
          <button
            onClick={onClose}
            className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700"
          >
            閉じる
          </button>
        </div>
      </div>
    </div>
  )
}

// ===================================================================
// 管理画面（管理者専用）
// 会議を「発行する」場所ではな�����、会議ポリシーを「設定する」場所。
// ・Meet 発行元アカウントの指定（オンライン会議で自動発行される Meet の主体）
// ・���定を入れる人（外部）が選べる開催形式の制限
// ・自動発行された Meet の確認用一覧（読み取り専用）
// ===================================================================
function ManagementScreen({
  groupId,
  groupName,
  members,
  accounts,
  memberships,
  setMemberships,
  currentUserId,
  confirmed,
  setConfirmed,
  settings,
  setSettings,
  externalHosts,
  setExternalHosts,
  resolveHostName,
  onRemoveMember,
  onDeleteGroup,
}: {
  groupId: string
  groupName: string
  members: Member[]
  accounts: Account[]
  memberships: Membership[]
  setMemberships: React.Dispatch<React.SetStateAction<Membership[]>>
  currentUserId: string
  confirmed: ConfirmedMeeting[]
  setConfirmed: React.Dispatch<React.SetStateAction<ConfirmedMeeting[]>>
  settings: MeetingSettings
  setSettings: React.Dispatch<React.SetStateAction<MeetingSettings>>
  externalHosts: ExternalHost[]
  setExternalHosts: React.Dispatch<React.SetStateAction<ExternalHost[]>>
  resolveHostName: (id?: string) => string
  onRemoveMember: (memberId: string) => void
  onDeleteGroup: () => void
}) {
  // このグループの所属関係（アカウント×ロール）
  const groupMemberships = memberships.filter((m) => m.groupId === groupId)
  // Meet を発行できるのは、このグループの会員アカウント＋管理者が登録した外部アカウント
  const meetableAccounts = groupMemberships
    .map((m) => accounts.find((a) => a.id === m.accountId))
    .filter((a): a is Account => Boolean(a))
  const [copiedId, setCopiedId] = useState<string | null>(null)
  // 管理者ロールの譲渡先
  const [transferTo, setTransferTo] = useState("")

  // 外部発行元アカウントの追加フォーム（メールアドレスだけで登録し、実際の発行時にそのアカウントでログインする）
  const [extEmail, setExtEmail] = useState("")
  const [extError, setExtError] = useState("")

  // グループ削除の確認モーダル
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  // メンバー削除の確認モーダル（削除対象の Member.id を保持）
  const [memberToDelete, setMemberToDelete] = useState<string | null>(null)

  // 管理者ロールを譲渡する（このグループ内のみ）。譲渡先を admin、それ以外を member にする。
  const transferAdmin = () => {
    if (!transferTo) return
    setMemberships((prev) =>
      prev.map((m) => {
        if (m.groupId !== groupId) return m
        if (m.accountId === transferTo) return { ...m, role: "admin" }
        if (m.accountId === currentUserId) return { ...m, role: "member" }
        return m
      }),
    )
    setTransferTo("")
  }

  // 外部アカウントを Meet 発行元として登録する。メールアドレスのみで追加し、
  // 実際に Meet を発行する際にそのアカウントでの Google ログインへ遷移する想定。
  const addExternalHost = () => {
    const email = extEmail.trim()
    if (!email) {
      setExtError("メールアドレスを入力してください。")
      return
    }
    const id = `ext${Date.now()}`
    setExternalHosts((prev) => [...prev, { id, name: email.split("@")[0], email }])
    setSettings((s) => ({ ...s, hostAccountId: id }))
    setExtEmail("")
    setExtError("")
  }

  const removeExternalHost = (id: string) => {
    setExternalHosts((prev) => prev.filter((h) => h.id !== id))
    // 発行元に指定していたら既定の会員アカウントへ戻す
    setSettings((s) => (s.hostAccountId === id ? { ...s, hostAccountId: meetableAccounts[0]?.id ?? "" } : s))
  }

  const otherAccounts = groupMemberships
    .filter((m) => m.accountId !== currentUserId)
    .map((m) => accounts.find((a) => a.id === m.accountId))
    .filter((a): a is Account => Boolean(a))

  // 確定済みの会議（新しい順で��なく日付・時刻順）。管理者はここから削除できる。
  const allMeetings = [...confirmed].sort((a, b) =>
    (a.dateKey + pad(a.startMin)).localeCompare(b.dateKey + pad(b.startMin)),
  )

  const deleteMeeting = (id: string) => setConfirmed((prev) => prev.filter((c) => c.id !== id))

  const copyUrl = (id: string, url: string) => {
    navigator.clipboard?.writeText(url)
    setCopiedId(id)
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1500)
  }

  const formatOptions: Array<{ value: MeetingSettings["allowedFormats"]; label: string; desc: string }> = [
    { value: "both", label: "両方", desc: "オンライン・対面のどちらも選べます" },
    { value: "online", label: "オンラインのみ", desc: "対面は選べません" },
    { value: "offline", label: "対面のみ", desc: "オンラインは選べません" },
  ]

  return (
    <main className="mx-auto w-full min-h-0 max-w-5xl flex-1 overflow-y-auto px-4 py-6">
      <header className="mb-5">
        <h1 className="text-lg font-semibold text-slate-900">会議設定 管理画面</h1>
        <p className="mt-1 text-sm text-slate-500">
          会議のポリシーを設定します。会議は予定を入れる人がオンラインを選んだ時に自動発行されます。
        </p>
      </header>

      {/* メンバー一覧（不要になったメンバーはここから削除できる） */}
      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Users className="h-4 w-4 text-sky-500" /> メンバー一覧
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          このグループのメンバ���です。不要になったメンバーは削除できます。メンバーの追加はカレンダー画面から行えます。
        </p>

        {members.length === 0 ? (
          <p className="text-sm text-slate-400">メンバーがいません。</p>
        ) : (
          <ul className="divide-y divide-slate-200 border-t border-slate-200">
            {members.map((m) => {
              const membership = groupMemberships.find((gm) => gm.memberId === m.id)
              const account = accounts.find((a) => a.id === membership?.accountId)
              const isSelf = membership?.accountId === currentUserId
              return (
                <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <span className="flex flex-wrap items-center gap-2 text-slate-700">
                    <span className="h-2 w-2 rounded-full" style={{ backgroundColor: m.color }} aria-hidden />
                    {m.name}
                    {account?.email && <span className="text-xs text-slate-400">{account.email}</span>}
                    {membership?.role === "admin" && (
                      <span className="rounded bg-sky-100 px-1.5 py-0.5 text-[11px] text-sky-600">管理者</span>
                    )}
                    {isSelf && <span className="text-[11px] text-slate-400">（自分）</span>}
                  </span>
                  {isSelf ? (
                    <span className="text-[11px] text-slate-400">
                      自分自身は削除できません
                    </span>
                  ) : (
                    <button
                      onClick={() => setMemberToDelete(m.id)}
                      className="flex flex-shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-red-500 hover:bg-red-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" /> 削除
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      {/* メンバー削除の確認モ��ダル */}
      {memberToDelete &&
        (() => {
          const target = members.find((m) => m.id === memberToDelete)
          if (!target) return null
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
              <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
                <h3 className="mb-2 text-sm font-semibold text-slate-900">メンバーを削除</h3>
                <p className="mb-5 text-sm leading-relaxed text-slate-600">
                  「{target.name}」をこのグループから削除します。よろしいですか。
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    onClick={() => setMemberToDelete(null)}
                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                  >
                    キャンセル
                  </button>
                  <button
                    onClick={() => {
                      onRemoveMember(memberToDelete)
                      setMemberToDelete(null)
                    }}
                    className="rounded-lg bg-red-500 px-3.5 py-2 text-sm font-medium text-white hover:bg-red-600"
                  >
                    削除する
                  </button>
                </div>
              </div>
            </div>
          )
        })()}

      {/* 管理者ロールの譲渡 */}
      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Settings className="h-4 w-4 text-sky-500" /> 管理者の譲渡
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          管理者はグループ作成者から始まります。別のメンバーに管理者ロールを譲渡できます（譲渡すると自分は会員に戻ります）。
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={transferTo}
            onChange={(e) => setTransferTo(e.target.value)}
            className="min-w-[16rem] rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-sky-400"
          >
            <option value="">譲渡先を選��…</option>
            {otherAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}（{a.email}）
              </option>
            ))}
          </select>
          <button
            onClick={transferAdmin}
            disabled={!transferTo}
            className="rounded-lg bg-slate-800 px-4 py-2 text-sm font-medium text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:bg-slate-300"
          >
            管理者を譲渡
          </button>
        </div>
      </section>

      {/* Meet 発行元アカウントの設定 */}
      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Video className="h-4 w-4 text-sky-500" /> Google Meet 発行元アカ���ント
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          オンライン会議が確定したとき、ここで指定したアカウントの Google Meet が自動で発行されます。
        </p>
        <select
          value={settings.hostAccountId}
          onChange={(e) => setSettings((s) => ({ ...s, hostAccountId: e.target.value }))}
          className="w-full max-w-md rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-sky-400"
        >
          <optgroup label="会員アカウント">
            {meetableAccounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}（{a.email}）
              </option>
            ))}
          </optgroup>
          {externalHosts.length > 0 && (
            <optgroup label="外部アカウント">
              {externalHosts.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}（{h.email}）
                </option>
              ))}
            </optgroup>
          )}
        </select>

        {/* 外部アカウントの登録（メールアドレスのみで追加し、発行時にそのアカウントでのログインへ遷移） */}
        <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="mb-1 text-xs font-medium text-slate-600">外部アカウントを発行元に追��</p>
          <p className="mb-3 text-[11px] leading-relaxed text-slate-500">
            会員以外の Google アカウントでも発行元にできます。メールアドレスだけで追加でき、実際に Meet
            を発行するときにそのアカウントでの Google ログインへ移動します。
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="mb-1 block text-[11px] font-medium text-slate-500">メールアドレス</label>
              <input
                type="email"
                value={extEmail}
                onChange={(e) => setExtEmail(e.target.value)}
                placeholder="you@example.com"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-sky-400"
              />
            </div>
            <button
              onClick={addExternalHost}
              className="flex items-center gap-1 rounded-lg bg-sky-500 px-3 py-2 text-sm font-medium text-white hover:bg-sky-600"
            >
              <Plus className="h-4 w-4" /> 追加する
            </button>
          </div>
          {extError && <p className="mt-2 text-xs text-red-500">{extError}</p>}

          {externalHosts.length > 0 && (
            <ul className="mt-3 divide-y divide-slate-200 border-t border-slate-200">
              {externalHosts.map((h) => (
                <li key={h.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="text-slate-700">
                    {h.name}
                    <span className="ml-1 text-xs text-slate-400">{h.email}</span>
                  </span>
                  <button
                    onClick={() => removeExternalHost(h.id)}
                    className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs text-red-500 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> 削除
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* 開催形式の制限 */}
      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Settings className="h-4 w-4 text-sky-500" /> 開催形式の制限
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          予定を入れる人（外部）が選べる開催形式を制限します。制限した形式は選択できなくなります。
        </p>
        <div className="flex flex-col gap-2">
          {formatOptions.map((opt) => (
            <label
              key={opt.value}
              className={`flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition ${
                settings.allowedFormats === opt.value
                  ? "border-sky-500 bg-sky-50"
                  : "border-slate-200 bg-white hover:bg-slate-50"
              }`}
            >
              <input
                type="radio"
                name="allowedFormats"
                className="mt-0.5"
                checked={settings.allowedFormats === opt.value}
                onChange={() => setSettings((s) => ({ ...s, allowedFormats: opt.value }))}
              />
              <span>
                <span className="font-medium text-slate-800">{opt.label}</span>
                <span className="mt-0.5 block text-xs text-slate-500">{opt.desc}</span>
              </span>
            </label>
          ))}
        </div>
      </section>

      {/* 所要時間の指定 */}
      <section className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-slate-800">
          <Settings className="h-4 w-4 text-sky-500" /> 所要時間の指定
        </h2>
        <p className="mb-4 text-xs text-slate-500">
          所要時間を固定すると、予定を入れる人（外部）は所要時間を変更できなくなります。「指定なし」の場合は自由に選べます。
        </p>
        <div className="flex flex-wrap gap-1.5">
          <button
            onClick={() => setSettings((s) => ({ ...s, fixedDurationMin: null }))}
            className={`rounded-lg border px-3 py-1.5 text-sm transition ${
              settings.fixedDurationMin == null
                ? "border-sky-500 bg-sky-500 text-white"
                : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
            }`}
          >
            指定なし
          </button>
          {DURATION_OPTIONS.map((opt) => (
            <button
              key={opt}
              onClick={() => setSettings((s) => ({ ...s, fixedDurationMin: opt }))}
              className={`rounded-lg border px-3 py-1.5 text-sm transition ${
                settings.fixedDurationMin === opt
                  ? "border-sky-500 bg-sky-500 text-white"
                  : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
              }`}
            >
              {durationLabel(opt)}
            </button>
          ))}
        </div>
      </section>

      {/* 自動発行された Meet の確認用一覧（読み取り専用） */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
        <h2 className="mb-1 text-sm font-semibold text-slate-800">確定済みの会議（{allMeetings.length}件）</h2>
        <p className="mb-4 text-xs text-slate-500">
          管理者は確定済みの会議を削除できます。オンライン会議には自動発行された Meet リンクが表示されます。
        </p>
        {allMeetings.length === 0 ? (
          <p className="text-sm text-slate-400">
            まだ確定済みの会議はありません。会議が確定すると、ここに表示されます。
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {allMeetings.map((c) => (
              <li key={c.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-slate-800">{c.title || "（無題��"}</span>
                    <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                      {c.format === "online" ? "オンライン" : "対面"}
                    </span>
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {c.dateKey} ・ {formatMinutes(c.startMin)}–{formatMinutes(c.startMin + c.durationMin)}
                    {c.format === "online" && <> ・ 主催：{resolveHostName(c.hostAccountId)}</>}
                  </div>
                  {c.meetUrl && (
                    <a
                      href={c.meetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-sky-600 hover:underline"
                    >
                      <Video className="h-3.5 w-3.5" /> {c.meetUrl}
                    </a>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {c.meetUrl && (
                    <button
                      onClick={() => copyUrl(c.id, c.meetUrl!)}
                      className="flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                    >
                      {copiedId === c.id ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-500" /> コピー済み
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5" /> リンクをコピー
                        </>
                      )}
                    </button>
                  )}
                  <button
                    onClick={() => deleteMeeting(c.id)}
                    className="flex items-center gap-1 rounded-lg border border-red-200 bg-white px-2.5 py-1.5 text-xs font-medium text-red-500 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> 削除
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 危険な操作：グループの削除 */}
      <section className="mt-6 rounded-xl border border-red-200 bg-red-50 p-5">
        <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-red-700">
          <Trash2 className="h-4 w-4" /> グループを削除
        </h2>
        <p className="mb-4 text-xs text-red-600">
          このグループのメンバー・確定済み会議・設定はすべて削除されます。この操作は取り消せません。
        </p>
        <button
          onClick={() => setDeleteConfirmOpen(true)}
          className="flex items-center gap-1 rounded-lg border border-red-300 bg-white px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-100"
        >
          <Trash2 className="h-4 w-4" /> このグループを削除する
        </button>
      </section>

      {deleteConfirmOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setDeleteConfirmOpen(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold text-slate-900">グループの削除</h3>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              グループ「{groupName}」を削除します。よろしいですか。
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setDeleteConfirmOpen(false)}
                className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm text-slate-600 hover:bg-slate-50"
              >
                キャンセル
              </button>
              <button
                onClick={() => {
                  setDeleteConfirmOpen(false)
                  onDeleteGroup()
                }}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-700"
              >
                削除する
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  )
}
