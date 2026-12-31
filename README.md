# NyAILipi

Prepare a Hindi draft order for one interim application. Review scans beside their transcripts, edit the draft, compare revisions and export a Word document.

This public edition uses your OpenAI API key for OCR and drafting. It works from the documents you provide and does not independently verify facts or legal citations. Review every draft before use.

## Video demo

https://github.com/user-attachments/assets/c9c87e06-b206-489f-8972-b26ba5367925

This recording shows an the private version of NyAILipi , NyAILipi-Core. It uses prepared transcripts for the D2 case and shows how to review documents and generate a Hindi draft order.

## Run locally

Install Python 3.11 or newer and Node.js with npm. From the repository folder, create a virtual environment and activate it.

```sh
python3 -m venv .venv
source .venv/bin/activate
```

On Windows PowerShell, use `py -m venv .venv` and `.venv\Scripts\Activate.ps1` instead.

```sh
python -m pip install -r requirements.txt
npm ci --prefix ui
python ui/server.py
```

Open [the workspace](http://127.0.0.1:8772). Keep the terminal open while you work.

## Generate an ordersheet

1. Select **Create new case**, then **Processing · OpenAI**. Enter your own [OpenAI API key](https://platform.openai.com/api-keys) and select **Done**.
2. Upload the application under **IA**. Add the plaint, replies, other documents and previous ordersheets as needed.
3. Select **Transcribe** for each document. Compare each page with the original, correct mistakes and mark it reviewed.
4. Check the case number, order date, court and parties. Add any **Judge’s instructions** and select **Generate draft**.
5. Verify the result against the record. Edit directly or add notes and select **Revise draft**. Accept or discard the changes.
6. Select **Download DOCX** or **Copy** before starting a new case or closing the tab.

## Privacy and cost

The UI runs on your computer. OCR sends scanned pages to OpenAI. Drafting sends the reviewed text, case details and instructions. Revisions also send the draft and notes. Only use documents you have permission to share. API charges may apply.

The app keeps the key in the current tab and clears it on reload or when you start a new case. Never commit a key or case file. Try a fictional case first.

## NyAILipi-Core

NyAILipi-Core is the private edition with local OCR, local language models and legal research tools. This public edition runs independently with the [basic prompts](ui/prompts.py) included here. You do not need Core access, a decryption key or a legal index.
