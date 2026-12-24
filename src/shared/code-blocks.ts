export interface TextBlock {
  code: boolean;
  text: string;
}

/** Lines that look like a log, a stack trace, a command or source code. One alone could be a sentence. */
const CODE_LINES = [
  /^\s*at \S+\(.*\)\s*$|^\s+at \S/, // Java, JavaScript and .NET stack frames
  /^\s*File ".+", line \d+|^Traceback \(most recent call last\)/,
  /^\s*(?:Caused by: |Exception in thread )|^\s*\.\.\. \d+ more$/,
  /^\s*(?:[\w$]+\.)*[A-Z][\w$]*(?:Exception|Error)\b(?::|\s*$)/,
  /^\s*\[?\d{4}[-/]\d\d[-/]\d\d[T ]\d\d:\d\d/,
  /^[A-Z][a-z]{2}\s+\d{1,2} \d\d:\d\d:\d\d /, // syslog
  /^\s*[[<(]?(?:TRACE|DEBUG|INFO|NOTICE|WARN|WARNING|ERROR|FATAL|CRITICAL|SEVERE)\b[\]>):| ]/,
  /^\s*(?:\$ [a-z.\/]|PS [A-Z]:\\[^>]*>|[A-Z]:\\[^>]*>|[\w.-]+@[\w.-]+:\S*[$#] )/,
  /^\s*<(?:\?xml|!DOCTYPE|\/?[a-z][\w:.-]*(?:\s[^<>]*)?\/?>)/i,
  /[{;]\s*$|^\s*[}\])]+[;,]?\s*$|^\s*"[^"]+"\s*:/,
  /^(?:\t| {4,})(?![-*•]\s|\d+[.)]\s)\S/, // indented, but not a nested list
];
const looksLikeCode = (line: string) => CODE_LINES.some((pattern) => pattern.test(line));

/** Splits text into prose and code. Fences the author typed are honoured, then removed. */
export function splitCode(text: string): TextBlock[] {
  const lines = text.split("\n");
  const blocks: TextBlock[] = [];
  let prose: string[] = [];
  const add = (code: boolean, part: string[]) => {
    while (part.length && !part[0]!.trim()) part.shift();
    while (part.length && !part.at(-1)!.trim()) part.pop();
    if (part.length) blocks.push({ code, text: part.join("\n") });
  };
  const addCode = (part: string[]) => {
    add(false, prose);
    prose = [];
    add(true, part);
  };

  for (let i = 0; i < lines.length; i++) {
    const fence = /^\s*(`{3,}|~{3,})\s*[\w+#.-]*\s*$/.exec(lines[i]!)?.[1];
    if (fence) {
      const close = lines.findIndex((line, j) => j > i && line.trim().startsWith(fence) && !line.trim().replaceAll(fence[0]!, ""));
      if (close > 0) {
        addCode(lines.slice(i + 1, close));
        i = close;
        continue;
      }
    }
    // Blank lines belong to a block only if more of it follows.
    let end = i;
    let found = 0;
    for (let j = i; j < lines.length; j++) {
      if (looksLikeCode(lines[j]!)) {
        found++;
        end = j;
      } else if (lines[j]!.trim() || j === i) break;
    }
    if (found >= 2) {
      addCode(lines.slice(i, end + 1));
      i = end;
    } else prose.push(lines[i]!);
  }
  add(false, prose);
  return blocks;
}
