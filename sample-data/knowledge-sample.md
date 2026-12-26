# Sample Knowledge Base (fictional persona)

This sample file demonstrates the knowledge-base format this repository expects:
one H1 title, then one `## Doc N: Title` section per retrievable chunk. The
ingestion script (`scripts/ingest.js`) splits on those `## Doc` headings and
embeds each section separately into pgvector. Replace this persona with your
own knowledge base to run the agent for real.

## Doc 1: Professional Identity

Jordan Avery is a Senior Software Engineer with 9 years of experience building
web platforms and data pipelines. Jordan currently works at Northwind Systems,
leading a team of five engineers on a customer-analytics product used by
40 enterprise clients. Jordan is based in Toronto, Canada, and is open to
remote roles across North America and Europe.

## Doc 2: Technical Skills

Jordan's core stack is TypeScript, React, Node.js and PostgreSQL, with
production experience in Go for performance-sensitive services and Python for
data tooling. Jordan has shipped systems on AWS and Azure, uses Terraform for
infrastructure, and applies Redis, Kafka and vector databases such as pgvector
in daily work.

## Doc 3: Education

Jordan holds a Bachelor of Applied Science in Computer Engineering from the
University of Waterloo (2012-2016), and completed a part-time certificate in
Applied Machine Learning from the same university in 2020.

## Doc 4: Career History

Jordan began as a full-stack developer at Brightline Retail (2016-2019),
building an order-management dashboard. From 2019 to 2022 Jordan was a backend
engineer at Halcyon Health, where Jordan designed the appointment-scheduling
service and introduced contract testing across 14 microservices. Since 2022
Jordan has led the analytics platform team at Northwind Systems.

## Doc 5: Selected Projects

Jordan's flagship project is Atlas, an internal developer portal that tracks
service ownership, on-call rotations and deployment health for 200+ services.
Jordan also built Larkspur, an open-source CLI that generates architecture
diagrams from Terraform state, with 1.2k GitHub stars.

## Doc 6: Availability and Contact

Jordan is open to senior engineering and engineering-management roles, prefers
hybrid or remote arrangements, and can start with one month's notice. For
hiring conversations, use the contact form in the chat window of this site.
