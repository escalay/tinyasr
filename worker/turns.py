def label_words(words, turns):
    """Match each word to its longest overlapping turn, breaking gaps by distance."""
    groups = []
    for word in words:

        def overlap(turn, word=word):
            return min(word["end"], turn.end) - max(word["start"], turn.start)

        label = max(turns, key=overlap).speaker if turns else "Unknown"
        word["speaker"] = label
        if not groups or groups[-1]["speaker"] != label:
            groups.append(
                {
                    "id": len(groups),
                    "start": word["start"],
                    "speaker": label,
                    "text": "",
                }
            )
        group = groups[-1]
        group["text"] = (group["text"] + " " + word["word"].strip()).strip()
        group["end"] = word["end"]
    return groups
