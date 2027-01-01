"""Offline JD analysis. Read public snapshots locally, emit only aggregate counts."""
import argparse
import csv
import hashlib
import html
import json
import re
from collections import Counter
from pathlib import Path


def rx(pattern):
    return re.compile(pattern, re.I)


ENGINEERING = rx(
    r'软件|开发|研发工程师|程序员|程序开发|前端|后端|全栈|服务端|后台|客户端|移动端|小程序|嵌入式|引擎|算法|'
    r'机器学习|深度学习|图形学|大模型|智能体|AI工程师|架构师|数据工程师|'
    r'\b(?:software|web|mobile|android|ios|data|machine learning|ai|ml|graphics|game|research|'
    r'infrastructure|platform|distributed systems|product|full[ -]?stack|front[ -]?end|back[ -]?end)'
    r' (?:development )?engineer(?:ing intern)?\b|\bdeveloper\b|java|golang|python|c\+\+|\.net')
EXCLUDE = rx(
    r'运营|销售|售前|售后|招聘|市场拓展|硬件|机械|电气|化学|客户开发|商务|供应商|地产|工艺|'
    r'评测产品|技术美术|产品实习|产品专家|产品负责人|产品策划|数据分析师|猎头|顾问|产品经理|测试|运维|行政|美术|设计师|教师|技术支持|项目经理|实施|培训|开发经理|'
    r'\b(?:director|manager|sales|marketing|hardware|recruiter|advocate|relations|designer|test|qa|support)\b')
CODE = rx(
    r'代码|编程|软件开发|软件研发|数据结构|程序开发|算法实现|编写程序|计算机科学|'
    r'python|golang|java|c\+\+|c#|\.net|linux|typescript|node\.?js|swift|kotlin|(?<![a-z])rust\b|pytorch|go(?= (?:programming|language)|[,、/，])|'
    r'(?<![a-z])(?:c语言|react|vue|css|php|scala|html5?|sql|unity)(?![a-z])|'
    r'coding|programming|software development|software engineering|write code|code review')
LABELS = {
    '前端': r'前端|前后端|front[ -]?end',
    '后端': r'后端|后台开发|服务端|服务器端|back[ -]?end|server[ -]?side',
    '全栈': r'全栈|full[ -]?stack',
    'AI Agent': r'智能体|(?<![a-z])(?:ai[ -]?)?agents?(?![a-z])|agentic',
    'AI Native': r'ai[ -]?native(?! (?:customers?|startups?|companies|clients?|businesses|employers?|culture))|ai\s*原生|原生\s*ai',
    '3D': r'三维|(?<![a-z0-9])u?3d(?![a-z0-9])|(?<![a-z])unity(?![a-z]| catalog)|unreal engine|虚幻引擎|图形渲染',
}
TITLE = {k: rx(v) for k, v in LABELS.items()}
FRONT = rx(r'(?<![a-z])react(?:\.js|js)?(?![a-z]|[ -]native)|vue(?:\.js|js)?(?![a-z])|angular\b|next\.?js|svelte|webpack|(?<![a-z])vite\b')
WEB = rx(r'html|css|javascript|typescript|web\s*(?:端|应用|页面|开发|开发框架|app|interface|ui)|浏览器')
BACK = rx(r'spring\s*(?:boot|cloud|mvc)|django|flask|fastapi|nestjs|express\.?js|微服务|microservices?')
SERVICE = rx(r'mysql|postgres|redis|mongodb|kafka|grpc|restful|rest api|数据库|database|分布式|distributed')
AI = rx(r'大模型|大语言模型|人工智能|生成式|llms?\b|language model|generative ai|genai|gpt|langchain|langgraph|多模态')
AGENT = rx(r'智能体|agentic|(?:ai|multi|llm)[ -]?agents?(?![a-z])|langgraph|(?<![a-z])autogen\b|crewai')
NATIVE = TITLE['AI Native']
D3 = rx(r'三维|(?<![a-z0-9])u?3d(?![a-z0-9])|(?<![a-z])unity(?![a-z]| catalog)|unreal engine|虚幻引擎|webgl|opengl|three\.js|图形渲染')
SKILLS = {
    k: rx(r'(?<![a-z])(?:' + v + r')(?![a-z])')
    for k, v in {
        'Python': 'python', 'Java': 'java', 'Go': 'golang|go(?= (?:programming|language)|[,、/，])', 'C++': r'c\+\+',
        'TypeScript': 'typescript', 'JavaScript': 'javascript', 'React': r'(?<![a-z])react(?:\.js|js)?',
        'Vue': r'vue(?:\.js|js)?', 'Spring': r'spring(?:boot|cloud)?', 'Node.js': r'node\.?js',
        'SQL': 'sql|mysql|postgresql', 'Redis': 'redis', 'Kubernetes': 'kubernetes|k8s',
        'LLM': 'llms?|大模型|大语言模型|large language models?', 'RAG': 'rag|检索增强',
        'LangChain': 'langchain', 'MCP': 'mcp|model context protocol', 'Unity': 'unity(?:3d)?(?! catalog)',
        'Unreal': 'unreal engine|ue[45]|虚幻引擎', 'PyTorch': 'pytorch', 'Linux': 'linux',
    }.items()
}


def classify(title, body):
    if len(body) < 80 or EXCLUDE.search(title) or not ENGINEERING.search(title) or not CODE.search(body):
        return None
    # A cooperating team or a single language is insufficient evidence for a second role.
    core = re.sub(r'(?:与|配合|协同|对接|协助|和|跟)(?:其他)?(?:前端|后端|服务端)(?:同学|团队|工程师)?', '', body)
    front = FRONT.search(core) and WEB.search(core)
    back = BACK.search(core) and SERVICE.search(core)
    full = TITLE['全栈'].search(title) or rx(r'负责.{0,16}全栈|全栈开发|full[ -]?stack (?:development|engineer|role)').search(core)
    result = set()
    if full or (front and back):
        result.add('全栈')
    else:
        if front or TITLE['前端'].search(title) or rx(r'负责.{0,15}前端|前端(?:页面|界面|功能|应用|组件|框架)开发|build.{0,32}front[ -]?end').search(core):
            result.add('前端')
        if back or TITLE['后端'].search(title) or rx(r'负责.{0,15}(?:后端|服务端)|(?:后端|服务端)(?:系统|服务|接口|架构)开发|build.{0,32}back[ -]?end').search(core):
            result.add('后端')
    text = title + ' ' + body
    if AGENT.search(text) or (AI.search(text) and TITLE['AI Agent'].search(text)):
        result.add('AI Agent')
    if NATIVE.search(text):
        result.add('AI Native')
    if D3.search(text):
        result.add('3D')
    return result


def blocks(text):
    # Isolate headings and bullets before removing shared corporate boilerplate.
    text = html.unescape(text)
    text = re.split(r'<div class="content-(?:conclusion|pay-transparency)"', text)[0]
    text = re.sub(r'</(?:p|li|div|h\d)>|<br\s*/?>', '\n', text)
    text = re.sub(r'<[^>]{1,300}>', ' ', text)
    return [re.sub(r'\s+', ' ', p).strip() for p in re.split(r'\n|(?<=。)|(?<=\. )', text) if p.strip()]


def strip_shared(records):
    by_employer = {}
    for company, title, body in records:
        by_employer.setdefault(company, []).append((title, blocks(body)))
    for company, jobs in by_employer.items():
        counts = Counter(line for _, lines in jobs for line in set(lines))
        for title, lines in jobs:
            kept = [s for s in lines if len(s) < 35 or counts[s] < max(5, len(jobs) * .20)]
            yield company, title, ' '.join(kept)


def aggregate(records):
    seen = set()
    scanned = covered = total = 0
    counts, named, employers = Counter(), Counter(), Counter()
    skills = {k: Counter() for k in LABELS}
    for company, title, body in records:
        scanned += 1
        body = re.sub(r'\s+', ' ', re.sub(r'<[^>]{1,300}>', ' ', html.unescape(body))).strip()
        key = hashlib.sha256((company + '\n' + title + '\n' + body).encode()).digest()
        if not body or key in seen:
            continue
        seen.add(key)
        roles = classify(title, body)
        if roles is None:
            continue
        total += 1
        employers[company] += 1
        covered += bool(roles)
        for role in roles:
            counts[role] += 1
            named[role] += bool(TITLE[role].search(title))
            skills[role].update(k for k, r in SKILLS.items() if r.search(body))
    return dict(scanned=scanned, unique=len(seen), total=total, covered=covered,
                sources=dict(sorted(employers.items())), roles=[
                    dict(name=k, count=counts[k], named=named[k],
                         skills=dict(sorted(skills[k].items(), key=lambda x: (-x[1], x[0]))[:6]))
                    for k in LABELS])


def archive(folder):
    for split in ['train', 'test', 'validation']:
        with (folder / (split + '.csv')).open(encoding='utf-8-sig', newline='') as file:
            for row in csv.DictReader(file):
                match = re.search(r'<岗位名称>(.*?)</岗位名称>.*?<岗位描述>(.*?)</岗位描述>', row['user'], re.S)
                yield ('中文历史集', *match.groups()) if match else ('中文历史集', '', '')


def overseas(folder):
    for path in sorted(folder.glob('jd-*')):
        seen = set()
        for job in json.loads(path.read_text())['jobs']:
            location = job['location']['name']
            key = job.get('internal_job_id') or job['id']
            if not location or key in seen or re.search(
                    r'china|shanghai|shenzhen|beijing|guangzhou|chengdu|hangzhou|hong kong|taiwan|taipei|macau|中国', location, re.I):
                continue
            seen.add(key)
            yield path.name[3:], job['title'], job['content'] or ''


def domestic(folder):
    names = dict(mt='美团', ne='网易', ant='蚂蚁集团', red='小红书', trip='携程')
    cities = rx('北京|上海|广州|深圳|杭州|成都|西安|武汉|南京|厦门|长沙|重庆|苏州|天津|合肥|郑州|青岛|'
                'beijing|shanghai|guangzhou|shenzhen|hangzhou|chengdu|nanjing|wuhan|suzhou')
    for source, company in names.items():
        seen = set()
        for path in sorted(folder.glob('cn-' + source + '-*')):
            data = json.loads(path.read_text())
            if source == 'ant':
                jobs = data['content']
            elif source == 'trip':
                jobs = data['retValue']['recruitJobAdList']
            else:
                jobs = data['data']['list']
            for j in jobs:
                key = j.get('id') or j.get('positionId') or j.get('jobUnionId')
                if not key or key in seen:
                    continue
                seen.add(key)
                place = j.get('cityList') or j.get('workPlaceNameList') or j.get('workLocations') or j.get('workplace') or j.get('cityName')
                if not cities.search(str(place)):
                    continue
                title = j.get('name') or j.get('positionName') or j.get('jobTitle')
                duty = j.get('jobDuty') or j.get('description') or j.get('duty') or ''
                skills = j.get('jobRequirement') or j.get('requirement') or j.get('qualification') or j.get('requirements') or ''
                if skills and (duty or source == 'trip'):
                    yield company, title, duty + ' ' + skills


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('date', help='Snapshot date in China')
    args = parser.parse_args()
    result = {'date': args.date}
    for read in [domestic, overseas, archive]:
        records = read(args.folder)
        sample = aggregate(records if read == archive else strip_shared(records))
        if not sample['total']:
            raise ValueError('No usable records in ' + read.__name__)
        result[read.__name__] = sample
    print(json.dumps(result, ensure_ascii=False, indent=2))
