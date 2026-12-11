"""Runs the shared cases (tests/shared/cases.json) against the Python core. Run: python3 -m unittest discover desktop/tests"""
import json, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..'))
import unpiece_core as U
C = json.load(open(os.path.join(HERE, '..', '..', 'tests', 'shared', 'cases.json'), encoding='utf-8'))

class Shared(unittest.TestCase):
    def test_detect(self):
        for c in C['detect']:
            with self.subTest(c['text']):
                f = U.detect(c['text'])
                self.assertEqual([x['type'] for x in f], c['types'])
                if 'levels' in c: self.assertEqual([x['level'] for x in f], c['levels'])
    def test_quasi(self):
        for c in C['quasi']:
            with self.subTest(c['text']): self.assertEqual(sorted(q['category'] for q in U.detect_quasi(c['text'])), sorted(c['categories']))
    def test_redact(self):
        for c in C['redact']:
            self.assertEqual(U.redact(c['text'], U.detect(c['text']))[0], c['safe'])
    def test_restore(self):
        for c in C['restore']:
            self.assertEqual(U.restore(c['reply'], c['map']), c['out'])
    def test_mosaic(self):
        for c in C['mosaic']:
            r = U.analyze(c['text'], {k: True for k in c['known']})
            self.assertEqual((r['mosaic']['before'], r['mosaic']['after'], r['mosaic']['crosses']), (c['before'], c['after'], c['crosses']))
            if 'generalised' in c: self.assertEqual(U.generalise(c['text'], r['quasi']), c['generalised'])

if __name__ == '__main__': unittest.main()
