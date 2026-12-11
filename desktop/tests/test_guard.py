"""Guard behaviour with a fake clipboard and fake dialogs. Run: python3 -m unittest discover desktop/tests"""
import os, sys, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
from unpiece_guard import Guard

class FakeBackend:
    def __init__(self, answers=None):
        self.clip = ''; self.answers = list(answers or []); self.asked = []; self.notes = []
    def read(self): return self.clip
    def write(self, t): self.clip = t
    def ask(self, msg, yes, no):
        self.asked.append(msg); return self.answers.pop(0) if self.answers else True
    def notify(self, m): self.notes.append(m)

class GuardTests(unittest.TestCase):
    def test_protects_copied_aadhaar(self):
        b = FakeBackend([True]); g = Guard(b)
        b.clip = 'My Aadhaar is 7341 8259 0643, fill the form'
        self.assertEqual(g.tick(), 'protected')
        self.assertEqual(b.clip, 'My Aadhaar is [AADHAAR_1], fill the form')
        self.assertIn('73', b.asked[0]); self.assertNotIn('7341 8259 0643', b.asked[0])  # dialog shows a masked value
        self.assertIsNone(g.tick())                                                      # no second prompt for our own safe text

    def test_keep_as_is_is_respected(self):
        b = FakeBackend([False]); g = Guard(b)
        b.clip = 'My PAN is ABCPE1234F'
        self.assertEqual(g.tick(), 'kept'); self.assertEqual(b.clip, 'My PAN is ABCPE1234F')
        b.clip = 'something else'; g.tick(); b.clip = 'My PAN is ABCPE1234F'
        self.assertIsNone(g.tick())                                                      # same text: not asked again

    def test_restores_labels_in_a_copied_reply(self):
        b = FakeBackend([True, True]); g = Guard(b)
        b.clip = 'My Aadhaar is 7341 8259 0643'; g.tick()
        b.clip = 'Enter [AADHAAR_1] in field 3.'
        self.assertEqual(g.tick(), 'restored'); self.assertEqual(b.clip, 'Enter 7341 8259 0643 in field 3.')

    def test_never_keep_values_are_not_restorable(self):
        b = FakeBackend([True]); g = Guard(b)
        b.clip = 'my cvv is 245'; g.tick()
        self.assertEqual(b.clip, 'my cvv is [CVV_1]'); self.assertNotIn('[CVV_1]', g.map)
        b.clip = 'Your [CVV_1] is noted'
        self.assertIsNone(g.tick())

    def test_ordinary_text_is_left_alone(self):
        b = FakeBackend(); g = Guard(b)
        b.clip = 'We sold 1250 units for Rs 45,000 this year'
        self.assertIsNone(g.tick()); self.assertEqual(b.asked, [])

if __name__ == '__main__': unittest.main()
