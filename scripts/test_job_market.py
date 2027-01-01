import json
import unittest
from pathlib import Path

from job_market import aggregate, classify, strip_shared, LABELS


class MarketTest(unittest.TestCase):
    def roles(self, text, title='软件工程师'):
        return classify(title, text + '。持续参与代码评审、改进交付流程、完善技术文档。' * 4)

    def test_duties_and_skills(self):
        self.assertEqual(self.roles('熟练掌握 Vue、TypeScript，配合后端开发接口。'), {'前端'})
        self.assertEqual(self.roles('基于 Spring Boot 和 Redis，协助前端工程师联调'), {'后端'})
        self.assertEqual(self.roles('React TypeScript Django PostgreSQL'), {'全栈'})
        self.assertEqual(self.roles('Java，关注人工智能，使用 Cursor'), set())
        self.assertEqual(self.roles('AI 原生应用，LangGraph 智能体和 Unity 3D'), {'AI Native', 'AI Agent', '3D'})

    def test_false_friends(self):
        self.assertEqual(self.roles('Community opportunity. Unity Catalog, support agent.'), set())
        self.assertIsNone(self.roles('Java Spring Cloud Redis', '产品经理'))
        self.assertIsNone(classify('前端工程师', 'React'))

    def test_repeated_company_intro(self):
        intro = 'We are an AI-native company that operates globally in multiple markets.'
        rows = [('a', str(i), intro + '<br>Python ' + str(i)) for i in range(7)]
        self.assertTrue(all(intro not in text for _, _, text in strip_shared(rows)))

    def test_denominator(self):
        job = ('a', '软件工程师', '使用 Python 完成功能开发和代码评审。' * 6)
        report = aggregate([job, job, ('a', '软件工程师', job[2] + 'AI Agent')])
        self.assertEqual((report['scanned'], report['unique'], report['total'], report['covered']), (3, 2, 2, 1))
        self.assertEqual(next(r for r in report['roles'] if r['name'] == 'AI Agent')['named'], 0)

    def test_shipped_snapshot(self):
        dataset = json.loads((Path(__file__).parents[1] / 'web/src/jobs/market.json').read_text())
        for key in ('domestic', 'overseas', 'archive'):
            sample = dataset[key]
            self.assertEqual(sum(sample['sources'].values()), sample['total'])
            self.assertTrue(0 < sample['covered'] <= sample['total'] <= sample['unique'] <= sample['scanned'])
            self.assertEqual([r['name'] for r in sample['roles']], list(LABELS))
            for row in sample['roles']:
                self.assertTrue(0 <= row['named'] <= row['count'] <= sample['covered'])
                self.assertTrue(all(0 < n <= row['count'] for n in row['skills'].values()))


if __name__ == '__main__':
    unittest.main()
