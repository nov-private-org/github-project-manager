import { readFileSync } from 'node:fs'
import { evaluate } from './engine.ts'
try {
  if(process.argv.length!==2) throw Error('仅支持从标准输入读取 JSON')
  const result=evaluate(JSON.parse(readFileSync(0,'utf8')))
  console.log(JSON.stringify(result,null,2))
  process.exitCode=result.decision==='ALLOW'?0:2
} catch (error) {
  console.log(JSON.stringify({decision:'INVALID',error:error instanceof SyntaxError?'JSON 格式错误':error.message}))
  process.exitCode=1
}
