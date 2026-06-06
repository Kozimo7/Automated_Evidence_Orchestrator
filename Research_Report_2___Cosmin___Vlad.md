## Department of Computer Science 

Faculty of Automatic Control and Computers National University of Science and Technology POLITEHNICA 

Bucharest 

**Research Report Nr. 2** Mireanu Cosmin-Andrei Achim Vlad-Andrei 

## **Thesis Title:** 

Automated Evidence Orchestration & Fact-Checking Workflow 

## **Scientific Research Supervisor:** 

Prof. Dr. Ing. Giorgiana Violeta VLASCEANU 

## **Master’s Program:** 

Technological Entrepreneurship and Management 

Bucharest 

2025 

In today’s digital environment, investigative journalism faces a big, paradoxical problem: the transition from scarcity of information to one of overwhelming abundance. Digitalisation across many bureaucratic and communication institutions has contributed to large-scale leaks comprising hundreds of thousands of unstructured documents, far exceeding the normal human processing capacity. Existing tools offer only partial solutions to the problem, forcing journalists to act as intermediaries who manually transfer and review data between fragmented applications. This fragmentation leads to a lack of shared context between tools and increases the risk of verification errors. The primary problem addressed in this thesis is the analysis of the limitations of manual information correlation in the face of massive, unstructured documents. 

The proposed solution aims to address this issue by adopting a ‘Humanin-the-Loop’ design approach that integrates artificial intelligence with diverse verification methods. This involves developing a unified digital workspace in which evidence is ingested, analysed, and verified in a single, secure environment, adapted to the needs of investigative reporters. 

To demonstrate and validate this approach, a preliminary prototype of an Automated Evidence Orchestrator was developed. This phase of the research focuses on the technology selection process—specifically evaluating graph databases and LLM frameworks—and the implementation of a functional prototype. The system centralises necessary services, including a Unified Ingestion Pipeline and Entity Extraction, moving beyond theoretical design to practical execution. By using a Graph-based Retrieval-Augmented Generation (GraphRAG) architecture, the prototype successfully correlates different formats while offering a deterministic validation interface. 

Preliminary results illustrate how this automated orchestration can practically elevate the journalist’s function from manual data processing to a high-level evidence-based assessment, ensuring accuracy and accountability in the age of big data. 

2 

## **Contents** 

|**1**|**Introduction**|**Introduction**|**4**|
|---|---|---|---|
||1.1|Project Introduction . . . . . . . . . . . . . . . . . . . . . . . . . . . .|5|
|||1.1.1<br>The Problem . . . . . . . . . . . . . . . . . . . . . . . . . . . .|5|
|||1.1.2<br>Motivation . . . . . . . . . . . . . . . . . . . . . . . . . . . . .|5|
|||1.1.3<br>The Solution . . . . . . . . . . . . . . . . . . . . . . . . . . . .|5|
|||1.1.4<br>Project Objectives . . . . . . . . . . . . . . . . . . . . . . . . .|6|
||1.2|Summary of Previous Research . . . . . . . . . . . . . . . . . . . . .|6|
|**2**|**Technology Selection and Documentation**||**8**|
||2.1|Technology Selection . . . . . . . . . . . . . . . . . . . . . . . . . . .|8|
||2.2|In-depth Documentation on Relevant Technologies<br>. . . . . . . . .|8|
|**3**|**System Architecture and Prototyping**||**9**|
||3.1|General Design of the Solution<br>. . . . . . . . . . . . . . . . . . . . .|9|
||3.2|Preliminary Prototype<br>. . . . . . . . . . . . . . . . . . . . . . . . . .|9|
||3.3|Challenges and Solutions<br>. . . . . . . . . . . . . . . . . . . . . . . .|9|
|**4**|**Results and Future Work**||**10**|
||4.1|Preliminary Results . . . . . . . . . . . . . . . . . . . . . . . . . . . .|10|
||4.2|Work Plan for the Next Semester (Research 3) . . . . . . . . . . . . .|10|
|**Bibliography**|||**11**|



3 

## **Chapter 1** 

## **Introduction** 

In the first phase of this research, the operational shift in investigative journalism, from a scarcity of information to an overwhelming abundance of unstructured data was established as a critical bottleneck. The digitalisation of bureaucracy and subsequent massive data leaks, such as the Panama[1] and Pandora Papers[2] , have far exceeded human processing capacity. 

While the previous report focused on domain analysis and the theoretical specification of an Automated Evidence Orchestration & Fact-Checking Workflow, this second report transitions to practical implementation. The focus now shifts toward the architectural design, the evaluation and selection of appropriate technologies, and the development of a preliminary functional prototype. By moving beyond a system specification, this phase aims to practically demonstrate how a Graph-based Retrieval-Augmented Generation (GraphRAG) architecture can securely and deterministically assist journalists in complex verification tasks. 

> 1https://www.icij.org/investigations/panama-papers/about-the-investigation/ 

> 2https://www.icij.org/investigations/pandora-papers/about-pandora-papers-investigation/ 

4 

Cha ter 1. Introduction p 

1.1. Project Introduction 

## **1.1 Project Introduction** 

## **1.1.1 The Problem** 

Despite critical information being more available than ever, it remains buried within millions of pages of unstructured data: emails, PDFs, scanned receipts, and audio recordings. To ingest and analyse these formats, journalists currently act as manual “middleware” between fragmented OCR, transcription, and linkanalysis tools. This fragmentation creates a high-pressure environment where the risk of verification oversight increases significantly [1]. Furthermore, the rapid rise of generative AI has accelerated information manipulation, expanding the journalist’s role from merely reporting facts to acting as a judge of truth against highly plausible synthetic media [2]. 

## **1.1.2 Motivation** 

Existing journalistic platforms largely fail to address the complex needs of multi-format evidence orchestration. Tools like **ICIJ Datashare**[3] excel at local privacy but lack native relationship mapping, while **OCCRP Aleph**[4] relies on rigid structured data schemas. **Google Pinpoint**[5] offers superior multimedia search but operates as a “black box,” raising data sovereignty concerns [3]. Furthermore, standard **Retrieval-Augmented Generation (RAG)**[6] implementations often fail in investigative contexts because they rely purely on semantic similarity. They struggle with logical reasoning across multiple documents and frequently hallucinate when confronted with conflicting evidence. 

## **1.1.3 The Solution** 

The proposed solution is an **Automated Evidence Orchestration & FactChecking Workflow** built on a “Human-in-the-Loop” design. Unlike traditional automated systems that attempt to determine an absolute truth, this platform functions as a deterministic verification assistant. It centralises data ingestion, 

> 3https://datashare.icij.org/ 

> 4https://aleph.occrp.org/ 

> 5https://journaliststudio.google.com/pinpoint/about/ 

> 6https://www.ibm.com/think/topics/retrieval-augmented-generation 

5 

1.2. Summar of Previous Research y 

Cha ter 1. Introduction p 

extracts verifiable claims using a local Knowledge Graph, and orchestrates the evidence for human review, presenting structured arguments linked directly to the primary sources (e.g., “Claim X is supported by Document A”). 

## **1.1.4 Project Objectives** 

While the ultimate goal is a fully fledged workspace, the specific objectives for this phase of the research are focused on prototype feasibility and technical validation. The primary objectives are: 

- **Technology Selection:** Experiment with and select the most appropriate graph database and Large Language Model (LLM) frameworks that can be securely deployed locally. 

- **PipelineDevelopment:** ImplementapreliminaryUnifiedIngestionPipeline capable of basic text extraction and automated Knowledge Graph construction. 

- **Deterministic Retrieval:** Test the GraphRAG engine’s ability to pull evidence and map relationships without semantic hallucinations. 

- **Prototype Demonstration:** Develop a functional user interface that allows a user to query the ingested data and review the orchestrated evidence, confirming the overall project feasibility. 

## **1.2 Summary of Previous Research** 

The previous research phase, documented in the first report, established the theoretical foundation for this project through a comprehensive domain study of Automated Fact-Checking (AFC) [4] and existing investigative tools. 

The domain study highlighted a distinct “capabilities gap” in the current landscape. Early AFC systems, such as **ClaimBuster** [5], pioneered the detection of check-worthy claims in political discourse but failed to automate verification against private, unstructured data. Furthermore, a comparative analysis of industry-standard tools- **ICIJ DataShare** , **OCCRP Aleph** , and **Google Pinpoint** - revealed a strict trade-off between data sovereignty and analytical power. Tools that offer strict local privacy often lack native relationship mapping, while highly 

6 

1.2. Summar of Previous Research y 

Cha ter 1. Introduction p 

capable analytical platforms operate as cloud-based “black boxes,” rendering them unsuitable for highly sensitive investigations. 

Crucially, the first report evaluated the limitations of standard **RetrievalAugmented Generation (RAG)** architectures. While RAG represents the industry standard for grounding LLMs in private data [6], it fundamentally struggles in investigative scenarios. Standard RAG relies purely on semantic similarity, leading to an inability to perform multi-document reasoning, structural context blindness, and “conflict hallucination” when faced with contradictory evidence. As noted in recent evaluations [7], these systems require significant human oversight to ensure accuracy. 

To resolve these limitations, the first report proposed the theoretical design for an **Automated Evidence Orchestrator** . This system transitions away from simple semantic search toward a **GraphRAG** architecture [8]. By treating documents as a structured Knowledge Graph, the system can perform multi-perspective queries [9] and utilize hybrid search (vector similarity combined with graph traversal). The core specification defined four critical modules: 

- **Ingestion and Normalisation:** A unified pipeline for secure, local OCR and transcription. 

- **Knowledge Extraction:** Structuring unstructured text into a local database of entities and relationships. 

- **Evidence Orchestration:** Retrieving linked evidence and calculating a probabilistic trust score based on source reliability [10]. 

- **Verification:** A deterministic, human-in-the-loop validation interface that generates an immutable audit trail [11]. 

Ultimately, the first report concluded that while AI cannot replace a journalist’s ethical judgment, a locally deployed, deterministic GraphRAG orchestrator is viable and to modern data leaks This technically necessary process securely. conclusion serves as the direct launchpad for the technology selection and prototyping phases detailed in this current report. 

7 

## **Chapter 2** 

## **Technology Selection and Documentation** 

## **2.1 Technology Selection** 

## **2.2 In-depth Documentation on Relevant Technologies** 

8 

## **Chapter 3** 

## **System Architecture and Prototyping** 

## **3.1 General Design of the Solution** 

- **3.2 Preliminary Prototype** 

## **3.3 Challenges and Solutions** 

9 

## **Chapter 4** 

## **Results and Future Work** 

## **4.1 Preliminary Results** 

## **4.2 Work Plan for the Next Semester (Research 3)** 

10 

## **Bibliography** 

- [1] S. Lewis and O. Westlund, “Big data and journalism: Epistemology, expertise, economics, and ethics,” _Digital Journalism_ , vol. 3, pp. 447–466, 11 2014. 

- [2] N. Bentzen, “Information manipulation in the age of generative artificial intelligence,” _EPRS_ | _European Parliamentary Research Service_ , 12 2025. 

- [3] S. T., “The challenges and role of modern journalism in digital media enterprises,” _ShodhKosh: Journal of Visual and Performing Arts_ , vol. 5, 07 2024. 

- [4] J. Thorne and A. Vlachos, “Automated fact checking: Task formulations, methods and future directions,” 2018. [Online]. Available: https: //arxiv.org/abs/1806.07687 

- [5] N. Hassan, G. Zhang, F. Arslan, J. Caraballo, D. Jimenez, S. Gawsane, S. Hasan, M. Joseph, A. Kulkarni, A. K. Nayak, V. Sable, C. Li, and M. Tremayne, “Claimbuster: the first-ever end-to-end fact-checking system,” _Proc. VLDB Endow._ , vol. 10, no. 12, p. 1945–1948, Aug. 2017. [Online]. Available: https://doi.org/10.14778/3137765.3137815 

- [6] R. Singhal, P. Patwa, P. Patwa, A. Chadha, and A. Das, “Evidence-backed fact checking using rag and few-shot in-context learning with llms,” 2024. [Online]. Available: https://arxiv.org/abs/2408.12060 

- [7] D. Russo, S. Menini, J. Staiano, and M. Guerini, “Face the facts! evaluating rag-based pipelines for professional fact-checking,” 2025. [Online]. Available: https://arxiv.org/abs/2412.15189 

- [8] C. N. Hang, P.-D. Yu, and C. W. Tan, “Trumorgpt: Graph-based retrievalaugmented large language model for fact-checking,” _IEEE Transactions on Artificial Intelligence_ , vol. 6, no. 11, p. 3148–3162, Nov. 2025. [Online]. Available: http://dx.doi.org/10.1109/TAI.2025.3567369 

11 

Biblio ra h g p y 

Biblio ra h g p y 

- [9] Y. Momii, T. Takiguchi, and Y. Ariki, “RAG-fusion based information retrieval for fact-checking,” in _Proceedings of the Seventh Fact Extraction and VERification Workshop (FEVER)_ , M. Schlichtkrull, Y. Chen, C. Whitehouse, Z. Deng, M. Akhtar, R. Aly, Z. Guo, C. Christodoulopoulos, O. Cocarascu, A. Mittal, J. Thorne, and A. Vlachos, Eds. Miami, Florida, USA: Association for Computational Linguistics, Nov. 2024, pp. 47–54. [Online]. Available: https://aclanthology.org/2024.fever-1.4/ 

- [10] H. Ou, G. Deng, X. Han, J. Zhang, X. He, H. Qiu, S. Guo, and T. Zhang, “Holmes: Automated fact check with large language models,” 05 2025. 

- [11] S. Lopez-Joya, J. A. Diaz-Garcia, M. D. Ruiz, and M. J. Martin-Bautista, “The blueprint of a new fact-checking system: A methodology to enrich rag systems with new generated datasets,” _Computers and Electrical Engineering_ , vol. 128, p. 110746, 2025. [Online]. Available: https://www.sciencedirect.com/science/article/pii/S0045790625006895 

12 

