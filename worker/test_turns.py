import unittest
from types import SimpleNamespace

from turns import label_words


class SpeakerTest(unittest.TestCase):
    def test_change_and_return(self):
        words = [{"word": str(i), "start": i, "end": i + 0.9} for i in range(4)]
        turns = [
            SimpleNamespace(speaker=s, start=a, end=b)
            for s, a, b in [("A", 0, 1.9), ("B", 2.1, 3.2), ("A", 3.2, 4)]
        ]
        groups = label_words(words, turns)
        self.assertEqual(
            [(g["speaker"], g["text"]) for g in groups],
            [("A", "0 1"), ("B", "2"), ("A", "3")],
        )
        self.assertEqual(words[2]["speaker"], "B")

    def test_no_voice(self):
        self.assertEqual(label_words([], []), [])
        self.assertEqual(
            label_words([{"word": "hello", "start": 0, "end": 1}], [])[0]["speaker"],
            "Unknown",
        )
