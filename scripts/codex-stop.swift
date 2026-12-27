// Same-user macOS accessibility bridge. No keystrokes, screen coordinates,
// "frontmost app" shortcuts, or writes to any conversation or Codex database.
import AppKit
import ApplicationServices

func output(_ s: String) {
    print(s)
    fflush(stdout)
}
func fail(_ reason: String) -> Never {
    output(reason)
    exit(2)
}
func get(_ e: AXUIElement, _ key: String) -> AnyObject? {
    var value: AnyObject?
    guard AXUIElementCopyAttributeValue(e, key as CFString, &value) == .success else { return nil }
    return value
}
func string(_ e: AXUIElement, _ key: String) -> String { get(e,key) as? String ?? "" }
func children(_ e: AXUIElement) -> [AXUIElement] { get(e,"AXChildren") as? [AXUIElement] ?? [] }
func role(_ e: AXUIElement) -> String { string(e,"AXRole") }
func name(_ e: AXUIElement) -> String {
    let label=string(e,"AXDescription")
    return label.isEmpty ? string(e,"AXTitle") : label
}
func matches(_ element: AXUIElement, depth: Int=0, test: (AXUIElement,String)->Bool) -> [AXUIElement] {
    if depth>41 { return [] }
    let r=role(element)
    if test(element,r) { return [element] }
    if ["AXStaticText","AXTextArea","AXLink","AXImage","AXTable","AXCode"].contains(r) { return [] }
    return children(element).flatMap { matches($0,depth:depth+1,test:test) }
}

guard AXIsProcessTrusted() else { fail("permission") }
let candidates=NSRunningApplication.runningApplications(withBundleIdentifier:"com.openai.codex")
guard candidates.count==1, let app=candidates.first else { fail("offline") }
let root=AXUIElementCreateApplication(app.processIdentifier)
AXUIElementSetMessagingTimeout(root,1)
func windows() -> [AXUIElement] { get(root,"AXWindows") as? [AXUIElement] ?? [] }
if CommandLine.arguments.count==2 && CommandLine.arguments[1]=="probe" {
    guard !windows().isEmpty else { fail("offline") }
    output("available")
    exit(0)
}
guard CommandLine.arguments.count==3,
      ["check","stop"].contains(CommandLine.arguments[1]),
      CommandLine.arguments[2].range(of:"^(0[1-9]|1[0-9]|20) .+ · .+$",options:.regularExpression) != nil else { fail("invalid") }
let title=CommandLine.arguments[2]
func busy(_ row: AXUIElement) -> Bool {
    if role(row) != "AXButton" || name(row) != title { return false }
    return children(row).contains {
        string($0,"AXSubrole")=="AXApplicationStatus" && ["正在处理","Working","In progress","Processing"].contains(name($0))
    }
}
func pairedRows() -> [(AXUIElement,AXUIElement)] {
    var rows:[(AXUIElement,AXUIElement)]=[]
    for window in windows() {
        let lists=matches(window) { e,r in
            r=="AXList" && ["蓝海工作流 中的聊天","Chats in 蓝海工作流"].contains(name(e))
        }
        for list in lists {
            for row in matches(list,test:{e,r in r=="AXButton" && name(e)==title}) {
                rows.append((window,row))
            }
        }
    }
    return rows
}
let rows=pairedRows()
guard rows.count==1, let (window,row)=rows.first else { fail("hidden") }
guard busy(row) else { fail("idle") }
if CommandLine.arguments[1]=="check" { output("working"); exit(0) }

func selected(_ window:AXUIElement) -> Bool {
    let toolbars=matches(window){_,r in r=="AXToolbar"}
    return toolbars.filter { bar in
        children(bar).contains { e in
            ["AXPopUpButton","AXButton"].contains(role(e)) && name(e)==title
        }
    }.count==1
}
func stopButtons() -> [AXUIElement] {
    // Only a real Stop control inside the same composer as the editable chat box.
    let boxes=matches(window){_,r in r=="AXTextArea"}
    var buttons:[AXUIElement]=[]
    for box in boxes {
        var el=box
        for _ in 0..<6 {
            guard let parent=get(el,"AXParent") else { break }
            el=parent as! AXUIElement
            if ["AXWebArea","AXWindow","AXScrollArea"].contains(role(el)) { break }
            let found=matches(el) { e,r in
                r=="AXButton" && ["停止","停止生成","停止响应","停止回复","停止运行","停止处理","停止回合","Stop","Stop generating","Stop response","Stop turn"].contains(name(e))
                && (get(e,"AXEnabled") as? Bool)==true
            }
            if !found.isEmpty { buttons.append(contentsOf:found); break }
        }
    }
    return buttons
}
if !selected(window) {
    guard busy(row), AXUIElementPerformAction(row,kAXPressAction as CFString) == .success else { fail("focus") }
}
var eligible=false
for _ in 0..<14 {
    if selected(window) && stopButtons().count==1 { eligible=true; break }
    Thread.sleep(forTimeInterval:0.12)
}
guard eligible else { fail(selected(window) ? "control" : "focus") }
output("ready")
// Parent verifies the exact thread ID, current turn ID and command expiry again.
guard readLine()=="confirm" else { fail("changed") }
let current=pairedRows()
guard current.count==1, let (w,r)=current.first, CFEqual(w,window),busy(r),selected(window) else { fail("changed") }
let buttons=stopButtons()
guard buttons.count==1, let button=buttons.first, selected(window),
      AXUIElementPerformAction(button,kAXPressAction as CFString) == .success else { fail("control") }
output("requested")
