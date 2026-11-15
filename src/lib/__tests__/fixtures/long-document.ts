/**
 * A ~300-page Arabic document for performance tests (X3): chapters of prose,
 * inline and display math with registry symbols, lists, tables, footnotes,
 * theorems and citations, repeated with varying numbers so formulas differ.
 */
export function longDocument(chapters = 60): string {
  const parts: string[] = ['---\nlang: ar\n---\n', '# كتاب طويل للاختبار\n'];
  for (let c = 1; c <= chapters; c++) {
    parts.push(`## الفصل ${c}\n`);
    for (let s = 1; s <= 5; s++) {
      parts.push(`### القسم ${c}.${s}\n`);
      for (let p = 1; p <= 4; p++) {
        const k = c * 100 + s * 10 + p;
        parts.push(
          `هذه فقرة طويلة من النص العربي في الفصل ${c} تشرح المفهوم رقم ${k} بالتفصيل، ` +
            `وتستعمل الدالة $\\jaa(${k}س) + \\jataa ص$ والنهاية $\\nihaya_{س \\to ${k}} \\frac{1}{س}$ ` +
            `مع المجموع $\\rsum_{ك=1}^{${k}} ك^2$ والتكامل $\\rint_0^{${k}} س\\,دس$ في سياق الكلام. ` +
            `ويستمر الشرح بجمل إضافية حتى تبلغ الفقرة طول صفحة عادية تقريبًا في كتاب علمي عربي[^f${k}].\n`,
        );
        parts.push(`[^f${k}]: حاشية رقم ${k} توضح المصدر.\n`);
      }
      const k = c * 10 + s;
      parts.push(`$$\nص = \\rsum_{ن=0}^{${k}} \\frac{س^ن}{ن!} + \\rsqrt{${k}} \\arReals\n$$ {#eq:c${c}s${s}}\n`);
      parts.push(`وكما في المعادلة [ref:eq:c${c}s${s}] نجد أن:\n\n1. البند الأول ${k}\n2. البند الثاني ${k}\n3. البند الثالث ${k}\n`);
      if (s === 3) {
        parts.push(`::: نظرية\nإذا كانت $س > ${k}$ فإن $\\jaa س < 1$.\n:::\n`);
        parts.push(`جدول: نتائج ${k}\n| أ | ب | ج |\n|---|---|---|\n| ${k} | ${k + 1} | ${k + 2} |\n| ${k * 2} | ${k * 3} | ${k * 4} |\n`);
      }
    }
  }
  return parts.join('\n');
}
