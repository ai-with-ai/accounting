import { Component, inject, OnDestroy } from '@angular/core';
import { LogService, LogEntry, LEVEL_LABEL, LEVEL_COLOR } from '../../services/log.service';

@Component({
  selector: 'app-log-panel',
  standalone: true,
  styleUrl: './log-panel.component.scss',
  templateUrl: './log-panel.component.html',
})
export class LogPanelComponent implements OnDestroy {
  logSvc = inject(LogService);

  levels = [
    { n: 10, label: 'TRACE', color: LEVEL_COLOR[10] },
    { n: 20, label: 'DEBUG', color: LEVEL_COLOR[20] },
    { n: 30, label: 'INFO',  color: LEVEL_COLOR[30] },
    { n: 40, label: 'WARN',  color: LEVEL_COLOR[40] },
    { n: 50, label: 'ERROR', color: LEVEL_COLOR[50] },
    { n: 60, label: 'FATAL', color: LEVEL_COLOR[60] },
  ];

  private interval: ReturnType<typeof setInterval> | null = null;

  constructor() {
    this.interval = setInterval(() => {
      if (this.logSvc.panelOpen()) this.logSvc.refresh();
    }, 5000);
  }

  ngOnDestroy() {
    if (this.interval) clearInterval(this.interval);
  }

  setFilter(n: number) {
    this.logSvc.filter.set(this.logSvc.filter() === n ? null : n);
  }

  formatTime(ts: number): string {
    return new Date(ts).toLocaleTimeString('en-GB', { hour12: false });
  }

  levelLabel(n: number): string { return LEVEL_LABEL[n] ?? String(n); }
  levelColor(n: number): string { return LEVEL_COLOR[n] ?? '#94a3b8'; }
  levelBg(n: number):    string { return (LEVEL_COLOR[n] ?? '#94a3b8') + '22'; }

  private SKIP = new Set(['level', 'time', 'module', 'msg', 'pid', 'hostname', 'err']);
  extraFields(entry: LogEntry): string {
    const pairs = Object.entries(entry)
      .filter(([k]) => !this.SKIP.has(k))
      .map(([k, v]) => `${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`);
    return pairs.join('  ');
  }
}
