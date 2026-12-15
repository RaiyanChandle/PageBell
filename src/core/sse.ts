export interface SseFrame {
  id?: string;
  event?: string;
  data: string;
}

export function createSseParser(onFrame: (frame: SseFrame) => void) {
  const decoder = new TextDecoder("utf-8", { fatal: false });
  let buffer = "";
  let currentId: string | undefined;
  let currentEvent: string | undefined;
  let dataLines: string[] = [];

  function dispatch() {
    if (dataLines.length === 0 && currentId === undefined && currentEvent === undefined) {
      return;
    }
    onFrame({
      id: currentId,
      event: currentEvent,
      data: dataLines.join("\n"),
    });
    currentId = undefined;
    currentEvent = undefined;
    dataLines = [];
  }

  function processLine(rawLine: string) {
    const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
    if (line === "") {
      dispatch();
      return;
    }
    if (line.startsWith(":")) {
      return;
    }
    const colonIdx = line.indexOf(":");
    const field = colonIdx === -1 ? line : line.slice(0, colonIdx);
    let value = colonIdx === -1 ? "" : line.slice(colonIdx + 1);
    if (value.startsWith(" ")) {
      value = value.slice(1);
    }

    if (field === "id") {
      if (!value.includes("\0")) {
        currentId = value;
      }
    } else if (field === "event") {
      currentEvent = value;
    } else if (field === "data") {
      dataLines.push(value);
    }
  }

  return {
    push(chunk: Uint8Array) {
      buffer += decoder.decode(chunk, { stream: true });
      let newlineIdx = buffer.indexOf("\n");
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx);
        buffer = buffer.slice(newlineIdx + 1);
        processLine(line);
        newlineIdx = buffer.indexOf("\n");
      }
    },
    end() {
      buffer += decoder.decode();
      if (buffer.length > 0) {
        processLine(buffer);
        buffer = "";
      }
      dispatch();
    },
  };
}
