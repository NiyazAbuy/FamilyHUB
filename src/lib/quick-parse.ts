import { addDays } from "./inventory";
import { WEEKDAYS, weekdayOf, type RecurrenceFrequency, type Weekday } from "./tasks";

// Shared by the server and the browser (no server-only imports here).
//
// Reads the date, time, repetition and urgency out of a short Russian phrase
// typed in the quick-add sheet: «оплатить квартиру 25 числа каждый месяц»,
// «завтра в 18:00 врач», «каждый понедельник вынести мусор срочно». What is
// recognized is removed from the title; the user always sees the result before
// saving (docs/DESIGN.md §7).

export type ParsedRecurrence = { freq: RecurrenceFrequency; interval: 1; byDay?: Weekday[] };

export type ParsedPhrase = {
  title: string;
  date: string | null;
  time: string | null;
  recurrence: ParsedRecurrence | null;
  urgent: boolean;
};

// A word boundary that also works for Cyrillic letters.
const B = String.raw`(?<![\p{L}\d])`;
const E = String.raw`(?![\p{L}\d])`;
const re = (source: string) => new RegExp(`${B}(?:${source})${E}`, "iu");

const MONTHS: ReadonlyArray<[string, number]> = [
  ["январ[яь]|янв", 1],
  ["феврал[яь]|фев", 2],
  ["марта?|мар", 3],
  ["апрел[яь]|апр", 4],
  ["ма[яй]", 5],
  ["июн[яь]|июн", 6],
  ["июл[яь]|июл", 7],
  ["августа?|авг", 8],
  ["сентябр[яь]|сен|сент", 9],
  ["октябр[яь]|окт", 10],
  ["ноябр[яь]|ноя", 11],
  ["декабр[яь]|дек", 12],
];
const MONTH_PATTERN = MONTHS.map(([pattern]) => pattern).join("|");

// Accusative after «в», nominative after «каждый», genitive is not needed.
const WEEKDAY_WORDS: ReadonlyArray<[string, Weekday]> = [
  ["понедельник", "MO"],
  ["вторник", "TU"],
  ["сред[уа]", "WE"],
  ["четверг", "TH"],
  ["пятниц[уа]", "FR"],
  ["суббот[уа]", "SA"],
  ["воскресенье", "SU"],
];
const WEEKDAY_PATTERN = WEEKDAY_WORDS.map(([pattern]) => pattern).join("|");
// «по понедельникам», Monday first like WEEKDAYS.
const WEEKDAY_PLURALS = [
  "понедельникам",
  "вторникам",
  "средам",
  "четвергам",
  "пятницам",
  "субботам",
  "воскресеньям",
];
const WEEKDAY_PLURAL = WEEKDAY_PLURALS.join("|");

function weekdayFromWord(word: string): Weekday | null {
  const lower = word.toLowerCase();
  return (
    WEEKDAY_WORDS.find(([pattern]) => new RegExp(`^(?:${pattern})$`, "u").test(lower))?.[1] ?? null
  );
}

function monthFromWord(word: string): number | null {
  const lower = word.toLowerCase();
  return MONTHS.find(([pattern]) => new RegExp(`^(?:${pattern})$`, "u").test(lower))?.[1] ?? null;
}

const pad = (value: number) => String(value).padStart(2, "0");

function validDate(year: number, month: number, day: number): string | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${pad(month)}-${pad(day)}`;
}

// The next date (today included) that falls on this day of the month.
function nextDayOfMonth(today: string, day: number): string | null {
  if (day < 1 || day > 31) return null;
  let year = Number(today.slice(0, 4));
  let month = Number(today.slice(5, 7));
  for (let step = 0; step < 13; step += 1) {
    const candidate = validDate(year, month, day);
    if (candidate && candidate >= today) return candidate;
    month += 1;
    if (month > 12) {
      month = 1;
      year += 1;
    }
  }
  return null;
}

// This year's date, or next year's when it has passed.
function nextDayOfYear(today: string, month: number, day: number): string | null {
  const year = Number(today.slice(0, 4));
  const thisYear = validDate(year, month, day);
  if (thisYear && thisYear >= today) return thisYear;
  return validDate(year + 1, month, day);
}

// The next such weekday; with `strict`, today does not count.
function nextWeekday(today: string, weekday: Weekday, strict: boolean): string {
  for (let offset = strict ? 1 : 0; offset < 8; offset += 1) {
    const day = addDays(today, offset);
    if (weekdayOf(day) === weekday) return day;
  }
  return today;
}

export function parsePhrase(text: string, today: string): ParsedPhrase {
  let rest = ` ${text.replace(/\s+/g, " ").trim()} `;
  let date: string | null = null;
  let time: string | null = null;
  let recurrence: ParsedRecurrence | null = null;
  let urgent = false;
  let monthDay: number | null = null;

  // Removes the first match and returns its groups.
  const take = (pattern: RegExp): RegExpExecArray | null => {
    const match = pattern.exec(rest);
    if (match) rest = `${rest.slice(0, match.index)} ${rest.slice(match.index + match[0].length)}`;
    return match;
  };

  if (take(re("срочно|важно"))) urgent = true;

  // Repetition.
  const everyWeekday = take(
    re(String.raw`кажд(?:ый|ую|ое)\s+(${WEEKDAY_PATTERN})|по\s+(${WEEKDAY_PLURAL})`),
  );
  if (everyWeekday) {
    const code = everyWeekday[1]
      ? weekdayFromWord(everyWeekday[1])
      : (WEEKDAYS[WEEKDAY_PLURALS.indexOf((everyWeekday[2] ?? "").toLowerCase())] ?? null);
    if (code) recurrence = { freq: "WEEKLY", interval: 1, byDay: [code] };
  }
  const everyMonthDay = recurrence
    ? null
    : take(re(String.raw`кажд(?:ое|ый)\s+(\d{1,2})(?:-?(?:е|го|ое))?(?:\s+числ[оа])?`));
  if (everyMonthDay) {
    recurrence = { freq: "MONTHLY", interval: 1 };
    monthDay = Number(everyMonthDay[1]);
  }
  if (!recurrence) {
    const every = take(
      re("кажд(?:ый|ую|ое)\\s+(день|неделю|месяц|год)|ежедневно|еженедельно|ежемесячно|ежегодно"),
    );
    if (every) {
      const unit = (every[1] ?? every[0]).toLowerCase();
      const freq: RecurrenceFrequency =
        unit.startsWith("ден") || unit.startsWith("ежедн")
          ? "DAILY"
          : unit.startsWith("недел") || unit.startsWith("еженед")
            ? "WEEKLY"
            : unit.startsWith("месяц") || unit.startsWith("ежемес")
              ? "MONTHLY"
              : "YEARLY";
      recurrence = { freq, interval: 1 };
    }
  }

  // Time: «в 18:00», «в 9.30», «в 7 вечера», «в 18», «18:00». A bare «в 25»
  // or «на 3 дня» is not a time: without minutes or «утра/вечера» only 7–23
  // count, and not before «числа», «-го» or a month.
  const clock = take(
    re(
      String.raw`(?:в|к)\s+(\d{1,2})[:.](\d{2})|(?:в|к)\s+(\d{1,2})(?:\s+час(?:а|ов)?)?\s+(утра|дня|вечера|ночи)|(?:в|к)\s+(7|8|9|1\d|2[0-3])(?:\s+час(?:а|ов)?)?(?!\s*(?:-|числ|го${E}|е${E}|му${E}|${MONTH_PATTERN}))|(\d{1,2}):(\d{2})`,
    ),
  );
  if (clock) {
    let hours = Number(clock[1] ?? clock[3] ?? clock[5] ?? clock[6]);
    const minutes = Number(clock[2] ?? clock[7] ?? "0");
    const part = clock[4]?.toLowerCase();
    if ((part === "дня" || part === "вечера") && hours < 12) hours += 12;
    if (part === "ночи" && hours === 12) hours = 0;
    if (hours <= 23 && minutes <= 59) time = `${pad(hours)}:${pad(minutes)}`;
  }

  // Date.
  const relative = take(re("сегодня|послезавтра|завтра"));
  if (relative) {
    const word = relative[0].toLowerCase();
    date = word === "сегодня" ? today : word === "завтра" ? addDays(today, 1) : addDays(today, 2);
  }
  if (!date) {
    const onWeekday = take(re(`(?:в|во)\\s+(${WEEKDAY_PATTERN})`));
    const weekday = onWeekday ? weekdayFromWord(onWeekday[1] ?? "") : null;
    if (weekday) date = nextWeekday(today, weekday, true);
  }
  if (!date) {
    const withMonth = take(
      re(String.raw`(\d{1,2})(?:-?го)?\s+(${MONTH_PATTERN})\.?(?:\s+(\d{4}))?`),
    );
    const month = withMonth ? monthFromWord(withMonth[2] ?? "") : null;
    if (withMonth && month) {
      const day = Number(withMonth[1]);
      date = withMonth[3]
        ? validDate(Number(withMonth[3]), month, day)
        : nextDayOfYear(today, month, day);
    }
  }
  if (!date) {
    const numeric = take(re(String.raw`(\d{1,2})\.(\d{1,2})(?:\.(\d{4}))?`));
    if (numeric) {
      const day = Number(numeric[1]);
      const month = Number(numeric[2]);
      date = numeric[3]
        ? validDate(Number(numeric[3]), month, day)
        : nextDayOfYear(today, month, day);
    }
  }
  if (!date) {
    const dayOfMonth = take(re(String.raw`(?:до\s+|к\s+)?(\d{1,2})(?:\s+числа|-?(?:го|му|е))`));
    if (dayOfMonth) {
      monthDay ??= Number(dayOfMonth[1]);
      date = nextDayOfMonth(today, Number(dayOfMonth[1]));
    }
  }

  // A repetition needs a first date.
  if (recurrence && !date) {
    if (monthDay !== null) date = nextDayOfMonth(today, monthDay);
    else if (recurrence.byDay?.[0]) date = nextWeekday(today, recurrence.byDay[0], false);
    else date = today;
  }

  const title = rest
    .replace(/\s+/g, " ")
    .replace(/(?:^|\s)(?:до|к|на|в|во)\s*$/iu, "")
    .replace(/^[\s,.;:–—-]+|[\s,.;:–—-]+$/gu, "")
    .trim();

  return {
    title: title ? title.charAt(0).toLocaleUpperCase("ru-RU") + title.slice(1) : "",
    date,
    time,
    recurrence,
    urgent,
  };
}
