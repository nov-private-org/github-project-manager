import Foundation
import PDFKit

func respond(_ result: [String: Any]) -> Never {
    guard let data = try? JSONSerialization.data(withJSONObject: result) else { exit(1) }
    FileHandle.standardOutput.write(data)
    exit(0)
}

let data = FileHandle.standardInput.readDataToEndOfFile()
guard !data.isEmpty, data.count <= 16 * 1024 * 1024,
      let pdf = PDFDocument(data: data) else { respond(["error": "PDF 无法打开，文件可能已损坏。"]) }
guard !pdf.isLocked, !pdf.isEncrypted, pdf.allowsCopying else {
    respond(["error": "仅支持未加密且允许复制文字的 PDF。"])
}
guard (1...300).contains(pdf.pageCount) else { respond(["error": "请拆成不超过 300 页的文件。"]) }
var pages = [String]()
var length = 0
for index in 0..<pdf.pageCount {
    let pageText = autoreleasepool {
        pdf.page(at: index)?.string?.replacingOccurrences(of: "\u{0000}", with: "")
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }
    length += pageText.utf8.count
    if length > 1_000_000 { respond(["error": "文字过多，请分章节导入。"]) }
    pages.append(pageText)
}
guard length > 0 else { respond(["error": "没有可提取的文字。扫描件需先完成文字识别。"]) }
respond(["text": pages.joined(separator: "\n\n"), "pages": pdf.pageCount])
