'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { Calendar, ChevronLeft, ChevronRight, Clock } from 'lucide-react';

interface DateTimePickerProps {
  label: string;
  value: string;
  onChange: (isoValue: string) => void;
  minDate?: Date;
  placeholder?: string;
}

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MINUTE_OPTIONS = [0, 15, 30, 45];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatTriggerLabel(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(d);
}

export function DateTimePicker({
  label,
  value,
  onChange,
  minDate,
  placeholder = 'Select date & time',
}: DateTimePickerProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const selectedDate = useMemo(() => {
    if (!value) return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }, [value]);

  const initialCursor = selectedDate ?? minDate ?? new Date();
  const [viewYear, setViewYear] = useState(initialCursor.getFullYear());
  const [viewMonth, setViewMonth] = useState(initialCursor.getMonth());

  useEffect(() => {
    if (!open) return;
    function handleOutside(e: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [open]);

  const activeDate = selectedDate ?? new Date(viewYear, viewMonth, 1, 18, 0, 0, 0);
  const hours24 = activeDate.getHours();
  const isPm = hours24 >= 12;
  const hour12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  const minute = activeDate.getMinutes();

  function commitDate(next: Date) {
    onChange(next.toISOString());
  }

  function handleDayClick(day: number) {
    const base = selectedDate ? new Date(selectedDate) : new Date(viewYear, viewMonth, day, 18, 0, 0, 0);
    base.setFullYear(viewYear, viewMonth, day);
    if (!selectedDate) {
      base.setHours(18, 0, 0, 0);
    }
    commitDate(base);
  }

  function updateTime(nextHour12: number, nextMinute: number, nextIsPm: boolean) {
    const base = selectedDate
      ? new Date(selectedDate)
      : new Date(viewYear, viewMonth, (minDate ?? new Date()).getDate(), 18, 0, 0, 0);
    let h24 = nextHour12 % 12;
    if (nextIsPm) h24 += 12;
    base.setHours(h24, nextMinute, 0, 0);
    commitDate(base);
  }

  function applyQuickPreset(daysFromNow: number, hour24: number) {
    const d = new Date();
    d.setDate(d.getDate() + daysFromNow);
    d.setHours(hour24, 0, 0, 0);
    setViewYear(d.getFullYear());
    setViewMonth(d.getMonth());
    commitDate(d);
  }

  function prevMonth() {
    if (viewMonth === 0) {
      setViewMonth(11);
      setViewYear((y) => y - 1);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewMonth(0);
      setViewYear((y) => y + 1);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  const firstDayOffset = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const monthLabel = new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
  }).format(new Date(viewYear, viewMonth, 1));

  const today = new Date();
  const displayLabel = formatTriggerLabel(value);

  return (
    <div ref={containerRef} className="relative">
      <label className="block text-xs font-semibold text-ink-muted mb-1.5">
        {label}
      </label>

      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full rounded-2xl border border-line bg-canvas/60 hover:bg-surface-muted/60 px-3.5 py-2.5 text-sm text-left flex items-center justify-between gap-2 transition-colors focus:outline-none focus:ring-2 focus:ring-ink/30"
      >
        <span className={displayLabel ? 'text-ink font-medium' : 'text-ink-muted'}>
          {displayLabel || placeholder}
        </span>
        <Calendar className="w-4 h-4 text-ink-muted shrink-0" />
      </button>

      {open && (
        <div className="absolute z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-3xl bg-surface border border-line shadow-2xl p-4 space-y-4">
          {/* Quick Presets */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => applyQuickPreset(1, 18)}
              className="px-2.5 py-1 rounded-full bg-surface-muted hover:bg-mint/30 text-[11px] font-semibold text-ink transition-colors"
            >
              Tomorrow · 6 PM
            </button>
            <button
              type="button"
              onClick={() => applyQuickPreset(7, 19)}
              className="px-2.5 py-1 rounded-full bg-surface-muted hover:bg-mint/30 text-[11px] font-semibold text-ink transition-colors"
            >
              Next Week · 7 PM
            </button>
            {minDate && (
              <button
                type="button"
                onClick={() => {
                  const plus3h = new Date(minDate.getTime() + 3 * 3600 * 1000);
                  setViewYear(plus3h.getFullYear());
                  setViewMonth(plus3h.getMonth());
                  commitDate(plus3h);
                }}
                className="px-2.5 py-1 rounded-full bg-surface-muted hover:bg-mint/30 text-[11px] font-semibold text-ink transition-colors"
              >
                +3 hrs
              </button>
            )}
          </div>

          {/* Month Navigation */}
          <div className="flex items-center justify-between">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Previous month"
              className="w-8 h-8 rounded-full bg-surface-muted hover:bg-line flex items-center justify-center text-ink"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="text-sm font-bold text-ink">{monthLabel}</span>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Next month"
              className="w-8 h-8 rounded-full bg-surface-muted hover:bg-line flex items-center justify-center text-ink"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          {/* Calendar Grid */}
          <div>
            <div className="grid grid-cols-7 gap-1 mb-1">
              {WEEKDAYS.map((wd) => (
                <div
                  key={wd}
                  className="text-center text-[11px] font-semibold text-ink-muted py-1"
                >
                  {wd}
                </div>
              ))}
            </div>
            <div className="grid grid-cols-7 gap-1">
              {Array.from({ length: firstDayOffset }).map((_, i) => (
                <div key={`empty-${i}`} />
              ))}
              {Array.from({ length: daysInMonth }).map((_, idx) => {
                const day = idx + 1;
                const isSelected =
                  selectedDate !== null &&
                  selectedDate.getFullYear() === viewYear &&
                  selectedDate.getMonth() === viewMonth &&
                  selectedDate.getDate() === day;
                const isToday =
                  today.getFullYear() === viewYear &&
                  today.getMonth() === viewMonth &&
                  today.getDate() === day;

                return (
                  <button
                    key={day}
                    type="button"
                    onClick={() => handleDayClick(day)}
                    className={`h-8 rounded-xl text-xs font-semibold tabular-nums relative flex items-center justify-center transition-colors ${
                      isSelected
                        ? 'bg-mint text-[#0D1510] font-bold shadow-xs'
                        : isToday
                          ? 'bg-surface-muted text-ink ring-1 ring-ink/30'
                          : 'text-ink hover:bg-surface-muted'
                    }`}
                  >
                    {day}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Time Selector */}
          <div className="pt-3 border-t border-line space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink-muted">
              <Clock className="w-3.5 h-3.5" />
              <span>Time</span>
            </div>

            <div className="flex items-center justify-between gap-2">
              <select
                aria-label="Hour"
                value={hour12}
                onChange={(e) =>
                  updateTime(Number(e.target.value), minute, isPm)
                }
                className="rounded-xl border border-line bg-canvas px-2.5 py-1.5 text-xs font-semibold text-ink"
              >
                {[12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((h) => (
                  <option
                    key={h}
                    value={h}
                    className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                  >
                    {pad2(h)}
                  </option>
                ))}
              </select>

              <span className="font-bold text-ink-muted">:</span>

              <select
                aria-label="Minute"
                value={MINUTE_OPTIONS.includes(minute) ? minute : 0}
                onChange={(e) =>
                  updateTime(hour12, Number(e.target.value), isPm)
                }
                className="rounded-xl border border-line bg-canvas px-2.5 py-1.5 text-xs font-semibold text-ink"
              >
                {MINUTE_OPTIONS.map((m) => (
                  <option
                    key={m}
                    value={m}
                    className="bg-white text-[#0D1510] dark:bg-[#152019] dark:text-[#F4F7F4]"
                  >
                    {pad2(m)}
                  </option>
                ))}
              </select>

              <div className="inline-flex rounded-xl bg-surface-muted p-0.5">
                {(['AM', 'PM'] as const).map((period) => {
                  const active = (period === 'PM') === isPm;
                  return (
                    <button
                      key={period}
                      type="button"
                      onClick={() =>
                        updateTime(hour12, minute, period === 'PM')
                      }
                      className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-colors ${
                        active
                          ? 'bg-ink text-canvas'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {period}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            className="w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-2 text-xs transition-colors"
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
}
