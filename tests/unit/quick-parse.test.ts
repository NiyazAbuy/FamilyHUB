import { describe, expect, it } from "vitest";

import { parsePhrase } from "@/lib/quick-parse";

// Wednesday, 2 December 2026.
const TODAY = "2026-12-02";
const parse = (text: string) => parsePhrase(text, TODAY);

describe("quick-add phrase", () => {
  it("keeps a plain title as typed, with a capital letter", () => {
    expect(parse("починить кран")).toEqual({
      title: "Починить кран",
      date: null,
      time: null,
      recurrence: null,
      urgent: false,
    });
  });

  it("reads relative days and times", () => {
    expect(parse("завтра в 18:00 врач")).toMatchObject({
      title: "Врач",
      date: "2026-12-03",
      time: "18:00",
    });
    expect(parse("позвонить маме сегодня в 9.30")).toMatchObject({
      title: "Позвонить маме",
      date: TODAY,
      time: "09:30",
    });
    expect(parse("послезавтра забрать посылку")).toMatchObject({ date: "2026-12-04" });
    expect(parse("встреча в 7 вечера")).toMatchObject({ title: "Встреча", time: "19:00" });
    expect(parse("тренировка в 19 часов")).toMatchObject({ title: "Тренировка", time: "19:00" });
    expect(parse("созвон 14:15")).toMatchObject({ title: "Созвон", time: "14:15" });
  });

  it("reads weekdays and calendar dates", () => {
    // Next Monday; «в среду» on a Wednesday means next week.
    expect(parse("в понедельник сдать отчёт")).toMatchObject({
      title: "Сдать отчёт",
      date: "2026-12-07",
    });
    expect(parse("в среду бассейн")).toMatchObject({ date: "2026-12-09" });
    expect(parse("родительское собрание 10 декабря в 19")).toMatchObject({
      title: "Родительское собрание",
      date: "2026-12-10",
      time: "19:00",
    });
    // A date that has passed this year is next year's.
    expect(parse("техосмотр 15 марта")).toMatchObject({ date: "2027-03-15" });
    expect(parse("страховка 01.02")).toMatchObject({ date: "2027-02-01" });
    expect(parse("оплатить свет до 25 числа")).toMatchObject({
      title: "Оплатить свет",
      date: "2026-12-25",
    });
    expect(parse("налог к 1-му")).toMatchObject({ title: "Налог", date: "2027-01-01" });
  });

  it("reads repetition and gives it a first date", () => {
    expect(parse("оплатить квартиру 25 числа каждый месяц")).toMatchObject({
      title: "Оплатить квартиру",
      date: "2026-12-25",
      recurrence: { freq: "MONTHLY", interval: 1 },
    });
    expect(parse("каждое 5 число передать показания")).toMatchObject({
      title: "Передать показания",
      date: "2026-12-05",
      recurrence: { freq: "MONTHLY", interval: 1 },
    });
    expect(parse("каждый понедельник вынести мусор")).toMatchObject({
      title: "Вынести мусор",
      date: "2026-12-07",
      recurrence: { freq: "WEEKLY", interval: 1, byDay: ["MO"] },
    });
    expect(parse("полить цветы по средам")).toMatchObject({
      date: TODAY,
      recurrence: { freq: "WEEKLY", byDay: ["WE"] },
    });
    expect(parse("зарядка каждый день в 8")).toMatchObject({
      title: "Зарядка",
      date: TODAY,
      time: "08:00",
      recurrence: { freq: "DAILY" },
    });
  });

  it("marks urgent tasks", () => {
    expect(parse("срочно записать сына к врачу")).toMatchObject({
      title: "Записать сына к врачу",
      urgent: true,
    });
  });

  it("does not take numbers that are not times or dates", () => {
    expect(parse("купить 3 батарейки")).toMatchObject({
      title: "Купить 3 батарейки",
      time: null,
      date: null,
    });
    expect(parse("уехать на 3 дня")).toMatchObject({ title: "Уехать на 3 дня", time: null });
    expect(parse("квартира 25")).toMatchObject({ title: "Квартира 25", date: null });
  });
});
