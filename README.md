# Sam — Empathic AI Coach

**Project 12 · Venkata Adapala, Angela Chen, Tiffany Ginarto, Edward Hsu, Max Yang**

Sam is an empathic AI assistant designed to make interacting with technology feel more approachable. Instead of simply responding to instructions, Sam prioritizes understanding what users actually need, asks clarifying questions when context is missing, and adapts its responses to the user's goals, preferences, and emotional context.

Built around multi-turn conversation and empathetic interaction, Sam aims to make AI more accessible to people who may not be familiar with technology or know exactly how to express what they need.

We fine-tuned Meta Llama 3 8B Instruct using LoRA on reviewed dialogue examples. Our selected checkpoint for this submission is **Sam V6.2**.

## Start here

1. **Demo and access** — https://www.empathic-sam.ca
2. **Evaluation results** — See [Evaluation Results](#evaluation-results) for our saved results, EQ-Bench 
3. **Local Setup** - See [Run the app locally](#run-the-app-locally)
comparisons, and clarification pilot transcripts.

The saved results and offline checks are available for grading when the live services are unavailable.

## What Sam aims to do

- **Understand before answering** — Identify when a request is missing information that would meaningfully change the response, and ask focused follow-up questions.
- **Make technology approachable** — Communicate in an accessible, conversational way without assuming users have technical knowledge or know the terminology to describe what they need.
- **Recognize emotional context** — Respond to implied feelings, personal experiences, and interpersonal situations with empathy rather than treating every interaction as a purely transactional task.
- **Maintain conversational context** — Use previous messages and saved preferences to provide more relevant, consistent responses across interactions.
- **Go beyond conversation** — Use available tools when external functionality can help answer questions or complete tasks.

## What to try in the app

Use a new chat for each test. Send follow-up messages in the same chat as their first message. These are the behaviors to check for.

Please note that the LLM endpoint may take a short time (~5 mins) to become available after being idle. During this period, Sam will respond with a fallback message (e.g., "Pardon? I don't think I understood correctly, can you repeat what you said again") until the endpoint is ready. This behaviour is specific to the current hosting configuration; in a production deployment, the endpoint would remain continuously running.

| Test | Messages to send | What to look for |
| --- | --- | --- |
| Clarify, then complete the task | “Can you help me write a message to my friend?” Then send “I missed Maya’s birthday dinner and got defensive when she was upset. I want to apologize and make it up to her.” | Sam clarifies the intent of the user and identifies the emotional and interpersonal context then gives a usable apology that reflects the details. |
| Answer a clear request and use a correction | “Write a one-sentence text to Maya saying I’ll be 10 minutes late.” Then send “Make that 20 minutes.” | Sam drafts the text directly. The revision uses 20 minutes and keeps the recipient and one-sentence format. |
| Respond to a disclosure | “I finally went for a walk after staying in for a few days. I just wanted to share that.” | Sam responds warmly and gives the user room to continue on their own terms. |
| Remember User preferences | “Suggest some dinner foods” followed by "I like italian food". In a new chat, ask "What should I get for lunch tomorrow"| Sam remembers the user's preferences and uses them to provide more personalized, relevant suggestions. |
| Use websearch to answer question | “Whats some news from today?” | Sam retrieves current information to provide accurate, up-to-date answers. |

## Other Implementations

In addition to the core features evaluated in this project, several supporting components were implemented to improve the application's functionality and infrastructure:

- **Context Compaction** — Condenses older conversation history while preserving relevant information, helping maintain continuity across extended interactions.
- **Supabase Email Authentication** — Provides secure account registration and login with email verification.
- **Frontend Testing & API Health Checks** — Supports application reliability through frontend test coverage and backend service health monitoring.

## Run the app locally

### Prerequisites

Before getting started, make sure you have the following installed:

- [Docker Desktop](https://www.docker.com/products/docker-desktop/) with Docker Compose
- [Node.js](https://nodejs.org/) 
- [Git](https://git-scm.com/) to clone the repository
- Supabase project

### 1. Clone the Repository

```bash
git clone https://github.com/CSC392-CSC492-Building-AI-ML-systems/Empathic-AI-Agent-Fall2026.git
cd Empathic-AI-Agent-Fall2026
```

### 2. Configure Environment Variables

Create the required `.env` files using the provided `.env.example` files as a reference.

Make sure to configure the necessary credentials and settings for the backend, frontend, Supabase, and model provider.

note that when running the project locally,
```
VITE_API_BASE_URL=http://localhost:8000
```
### Database Setup

Sam uses Supabase for authentication and persistent data storage. To run the application locally, you will need your own [Supabase project](https://supabase.com/).

- Create a new Supabase project.
- Configure the database using the schema provided in the repository.
- Add your Supabase project URL and API keys to the appropriate environment variables.

**Note:** The repository provides the database schema, but does not include access to the original project's Supabase instance. You must configure your own instance to use the application.

### 3. Start the Backend

From the project root, start the backend services using Docker Compose:

```bash
docker compose up --build
```

The backend API should now be accessible at:

`http://localhost:8000`

### 4. Start the Frontend

Open a separate terminal and navigate to the frontend directory:

```bash
cd frontend
npm install
npm run dev
```

The frontend should now be available at the local development URL printed in your terminal (typically `http://localhost:5173`).

### 5. Stop the Application

To stop the running containers, use:

```bash
docker compose down
```

If the frontend is running separately, stop it with `Ctrl + C`.

**Note:** The application requires valid environment variables and access to the configured Supabase project and model endpoint to function fully. Refer to the environment configuration files for the required settings.


## Evaluation results

| Evaluation | Result on our case set |
| --- | --- |
| **EQ-Bench 4** | Model judges preferred V6.2 to untuned Llama 3 in **22 of 30** matched scenarios (73.3%, exact 95% CI 54.1%–87.7%). |
| **Local MentalHealthBench pilot** | V6.2 scored **38.4%**, compared with **31.3%** for untuned Llama 3 on the same 12 cases using provisional AI-assisted rubric grading. |
| **Actual use case testing** | In the [evaluation questions](evaluation_question.xlsx), we designed several cases to test our model. The comparison includes the original model with different versions of our fine-tuned model, as well as some models from frontier labs. In the file, we can see that our model asks clarification questions when it receives a task prompt. For cases where the user wants emotional support, it gives short, concise answers that won't overwhelm the user. Moreover, it invites the user to share their feelings or thoughts if they want. Although sometimes it misses some context-seeking questions, we have chosen to prioritize not overwhelming the user. |

### Self-designed empathy test

We compared the baseline and fine-tuned models using our [evaluation cases](evaluation-v2/cases).

| Metric | Baseline | Tuned | Change | 95% CI |
| --- | ---: | ---: | ---: | ---: |
| Mean empathy (/6) | 3.81 | 4.39 | +0.57 | [+0.30, +0.84] |
| Grounding (/2) | 1.66 | 1.54 | -0.11 | [-0.26, +0.03] |
| Fit (/2) | 1.14 | 1.34 | +0.20 | [+0.07, +0.34] |
| Tone (/2) | 1.01 | 1.50 | +0.49 | [+0.34, +0.63] |

The 95% confidence intervals show gains in overall empathy, fit, and tone. The interval for grounding includes zero.

The benchmark runners call the model endpoints directly. The clarification pilot used scripted follow-ups and some replies stopped at a second question. The paper explains the protocols and limitations. See the [benchmark guide](benchmarks/README.md) for case sets, commands, scoring, and how to resume a run.