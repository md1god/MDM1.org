# MDM1 Academy — how to add a course

The academy is generated from JSON at deploy time; edit the curriculum, not the
generated `academy/` folder.

1. Add or edit a file in `data/academy/` (`*.json` are merged in name order).
2. Each file may define `audiences`, `levels` and `tracks` (the first file
   already defines the shared audience and level lists).
3. A track has one or more courses; a course has modules (one per level),
   lessons and a quiz:

```json
{
  "tracks": [
    {
      "id": "cooking",
      "title": "الطبخ",
      "icon": "🍳",
      "summary": "…",
      "courses": [
        {
          "id": "home-cooking",
          "title": "الطبخ المنزلي",
          "summary": "…",
          "level": "beginner",
          "hours": 4,
          "audiences": ["adults", "homemakers"],
          "outcomes": ["…"],
          "modules": [
            {
              "title": "المستوى الأول",
              "level": "beginner",
              "lessons": [
                {
                  "title": "درس",
                  "body": ["فقرة أولى", "فقرة ثانية"],
                  "bullets": ["نقطة"],
                  "code": "اختياري",
                  "exercise": "تمرين عملي"
                }
              ]
            }
          ],
          "quiz": [
            { "q": "سؤال؟", "options": ["أ", "ب"], "answer": 1, "why": "الشرح" }
          ]
        }
      ]
    }
  ]
}
```

4. Build and test:

```bash
node scripts/build-academy.js      # writes academy/ (git-ignored; deploy rebuilds it)
node --test tests/academy-build.test.js
```

Every course must keep three levels (one module per level), at least six
lessons, and at least three quiz questions: the tests enforce that. All text is
escaped by the builder; never put raw HTML in the JSON.
