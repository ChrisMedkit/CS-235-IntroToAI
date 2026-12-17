# Glucose Data Gen: Note Card Script

For **Synthetic_Glucose_Presentation_Simple.pptx**. One card per slide (the Sources slide needs no card). About 7 minutes.
*Italic* = what to point at.

---

## Card 1: Title

- Hi, I'm Chris. My project is **Glucose Data Gen**: using AI to make **realistic, private glucose data**.
- I'll cover five things: the problem, how the AI works, the test, the risks, and my conclusion.

---

## Card 2: The problem

- **My question:** can AI make fake glucose data that looks real, **spikes included**, without exposing real patients?
- Glucose monitors check blood sugar **every 5 minutes**. Since **2024** anyone can buy one.
- **115 million** U.S. adults have prediabetes.
- Apps for these monitors need **lots of realistic data** to test on.
- But real readings can **identify a person**, so they can't be shared.
- And most fake-data tools **smooth out the spikes**, which are exactly what the apps look for.

---

## Card 3: Medical terms

- **Glucose** = blood sugar. It's measured in **mg/dL**.
- A **CGM** is the sensor on the last slide.
- **Normal range** is about **70 to 180**.
- **Prediabetes** = higher than normal. **Type 2** = the body doesn't use insulin well.
- *Point at the chart:* after every **meal**, glucose **spikes**.
- My spike rule: up **30 mg/dL in 15 minutes**.

---

## Card 4: How it works (the idea)

- The AI is a **recurrent neural network (RNN)** called a **GRU**.
- It's a **generative model**: it learns from real data, then makes new data.
- Think **autocomplete**: your phone guesses your next word, this guesses the **next reading**.
- *Go down the 4 steps:* look back an hour (**12 readings, 5 minutes apart**), guess a range, **pick at random**, repeat 12 times.
- *Point at the diagram:* it reads one value at a time and passes a **memory** forward.
- Picking at random means **every run is a different hour**.

---

## Card 5: The GRU

- **GRU** = Gated Recurrent Unit, a type of neural network with memory.
- *Point at r and z:* two **gates** decide what to **keep** and what to **forget**.
- That's how it notices a rise has started and **keeps it going**, like a real spike.
- It outputs a **range**, not one number.
- Mine: **2 layers, 64 units**, in PyTorch.

---

## Card 6: The comparison model (AR)

- To compare, I used a **simple statistics formula** called AR.
- It guesses the next reading as an **average of recent readings**, plus a little randomness.
- It's fast and simple, but it comes out **smooth**, so it **misses spikes**.
- If AI can't beat a simple formula, it's not worth it.

---

## Card 7: The test: how I ran it

- *Go down the 5 steps:* cleaned data from **45 adults**, hid **7 test people** until the end, trained both models, made **20 fake hours** from every real test hour, compared them with what really happened.
- *Point at the table:* one Jupyter notebook, **my own laptop**, a small model (about **38,000 parameters**), free public data.
- **Anyone can do this.** A gaming GPU or a **free Google Colab GPU** is more than enough.

---

## Card 8: The test: one example hour

- From one real hour, each model makes **20 fake next hours**.
- *Point at the dashed line:* what really happened. It **spikes** after 30 minutes.
- *Point right, at orange:* some GRU hours **climb just as fast**.
- *Point left, at blue:* AR stays in a **smooth fan**.

---

## Card 9: The test: results

- Tested on **1,636** real hours.
- *Point at the bars:* fast changes. Real **1.83%** (black), GRU **2.00%** (orange), AR only **0.75%** (blue).
- *Point at "How close is the fake data to real?":* W = distance to real, **lower is better**. GRU **0.60**, AR **0.96**.
- The difference is **real, not luck**.
- Spike hours: real **10%**, GRU **11%**, AR **7%**.

---

## Card 10: Limitations and risks

- **Privacy:** fake data can still copy real people, so it needs a privacy check.
- **Small data:** only **45 adults**. Not children or insulin users.
- **Not perfect:** **0.60** vs. the best possible **0.06**.
- **Misuse:** it's so easy to run that anyone could fake study results.
- **Not medical advice:** for testing tools, never diagnosing.

---

## Card 11: Conclusion

- **AI can make fake glucose data that keeps realistic spikes.**
- It beat the simple model, which smoothed them away.
- This could let people build health apps **without patient records**, if privacy and misuse are checked.
- Next: add **meals and time of day**, and run a **privacy check**.
- "Thank you! Any questions?"
