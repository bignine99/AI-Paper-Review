import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import { GoogleGenAI, Type, GenerateContentResponse } from "@google/genai";

// Set the workerSrc for pdf.js
if (typeof window !== 'undefined' && 'pdfjsLib' in window) {
    // @ts-ignore
    window.pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js`;
}

const API_KEY = process.env.API_KEY;

const ScoreBar = ({ score }) => {
    const percentage = score * 10;
    return (
        <div className="score-bar-container" title={`평점: ${score}/10`}>
            <div className="score-bar-fill" style={{ width: `${percentage}%` }}>
                {score}/10
            </div>
        </div>
    );
};

const AnalysisCard = ({ title, data, className = '' }) => {
    const renderContent = () => {
        if (!data && data !== 0) return <p>정보 없음</p>;

        if (typeof data === 'string' || typeof data === 'number') {
            if (title === "실무적용가능성" || (data && typeof data === 'number' && title.includes('점수'))) {
                 return <ScoreBar score={Number(data)} />;
            }
            return <p>{data}</p>;
        }

        if (Array.isArray(data)) {
            return (
                <ul>
                    {data.map((item, index) => <li key={index}>{item}</li>)}
                </ul>
            );
        }

        return Object.entries(data).map(([key, value]) => (
            <div key={key} style={{ marginBottom: '1rem' }}>
                <p><strong>{key}:</strong></p>
                {renderValue(key, value)}
            </div>
        ));
    };

    const renderValue = (key, value) => {
        if ((key === "실무적용가능성" || key.includes('점수')) && typeof value === 'number') {
            return <ScoreBar score={value} />;
        }
        if (Array.isArray(value)) {
            return <ul>{value.map((item, index) => <li key={index}>{item}</li>)}</ul>;
        }
        return <p>{String(value)}</p>;
    };

    return (
        <div className={`card ${className}`}>
            <h2>{title}</h2>
            <div className="card-content">{renderContent()}</div>
        </div>
    );
};


const App = () => {
    const [file, setFile] = useState(null);
    const [fileName, setFileName] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState('');
    const [analysisResult, setAnalysisResult] = useState(null);

    const handleFileChange = (event) => {
        const selectedFile = event.target.files[0];
        if (selectedFile && selectedFile.type === "application/pdf") {
            setFile(selectedFile);
            setFileName(selectedFile.name);
            setError('');
            setAnalysisResult(null);
        } else {
            setError("PDF 파일만 업로드해주세요.");
            setFile(null);
            setFileName('');
        }
    };

    const extractTextFromPdf = async (file) => {
        // @ts-ignore
        const pdfjsLib = window.pdfjsLib;
        const fileReader = new FileReader();
        
        return new Promise((resolve, reject) => {
            fileReader.onload = async (event) => {
                try {
                    const typedarray = new Uint8Array(event.target.result as ArrayBuffer);
                    const pdf = await pdfjsLib.getDocument({ data: typedarray }).promise;
                    let fullText = '';
                    for (let i = 1; i <= pdf.numPages; i++) {
                        const page = await pdf.getPage(i);
                        const textContent = await page.getTextContent();
                        const pageText = textContent.items.map(item => item.str).join(' ');
                        fullText += pageText + '\n\n';
                    }
                    resolve(fullText);
                } catch (e) {
                    reject(new Error("PDF 텍스트를 추출하는 데 실패했습니다."));
                }
            };
            fileReader.onerror = () => reject(new Error("파일을 읽는 데 실패했습니다."));
            fileReader.readAsArrayBuffer(file);
        });
    };

    const handleAnalyze = async () => {
        if (!file) {
            setError("분석할 PDF 파일을 먼저 선택해주세요.");
            return;
        }

        setIsLoading(true);
        setError('');
        setAnalysisResult(null);

        try {
            const text = await extractTextFromPdf(file);
            if (!String(text).trim()) {
                throw new Error("PDF에서 텍스트를 추출할 수 없었습니다. 텍스트 기반 PDF인지 확인해주세요.");
            }
            
            const ai = new GoogleGenAI({ apiKey: API_KEY });

            const PROMPT = `
            당신은 건설 및 토목공학 분야의 박사급 연구자입니다. 다음은 한 연구 논문의 텍스트입니다. 이 텍스트를 분석하여 요청된 JSON 형식으로만 결과를 반환해주세요. 다른 설명이나 텍스트는 포함하지 마세요. 만약 특정 정보를 찾을 수 없다면, 해당 필드에 "정보 없음"이라고 기입하거나 빈 배열[]로 남겨두세요.

            논문 텍스트:
            ---
            ${text}
            ---
            `;
            
            const responseSchema = {
                type: Type.OBJECT,
                properties: {
                    "논문_기본정보": { type: Type.OBJECT, properties: { "제목": { type: Type.STRING }, "저자": { type: Type.ARRAY, items: { type: Type.STRING } }, "출판년도": { type: Type.STRING }, "저널명": { type: Type.STRING }, "키워드": { type: Type.ARRAY, items: { type: Type.STRING } } } },
                    "연구_개요": { type: Type.OBJECT, properties: { "연구목적": { type: Type.STRING }, "연구방법": { type: Type.STRING }, "주요결과": { type: Type.ARRAY, items: { type: Type.STRING } }, "결론": { type: Type.STRING } } },
                    "건설업_적용성": { type: Type.OBJECT, properties: { "적용분야": { type: Type.ARRAY, items: { type: Type.STRING } }, "실무적용가능성": { type: Type.INTEGER, description: "1-10점 사이의 점수" }, "적용방안": { type: Type.STRING } } },
                    "중요한_문제점_분석": {
                        type: Type.OBJECT,
                        properties: {
                            "제기된_문제점": { type: Type.ARRAY, items: { type: Type.STRING }, description: "논문에서 제기되거나 분석된 주요 문제점들" },
                            "문제의_중요도": { type: Type.STRING, description: "해당 문제점들이 건설 산업에서 갖는 중요성에 대한 설명" }
                        }
                    },
                    "데이터_정보": { type: Type.OBJECT, properties: { "사용데이터": { type: Type.STRING }, "분석방법": { type: Type.STRING }, "핵심지표": { type: Type.ARRAY, items: { type: Type.STRING } } } },
                    "요약": { type: Type.STRING },
                    "방법론_상세": { type: Type.OBJECT, properties: { "연구설계": { type: Type.STRING }, "표본크기": { type: Type.STRING }, "분석도구": { type: Type.ARRAY, items: { type: Type.STRING } }, "통계기법": { type: Type.ARRAY, items: { type: Type.STRING } } } },
                    "핵심_수치결과": { type: Type.OBJECT, properties: { "주요통계값": { type: Type.OBJECT, properties: { "평균": { type: Type.STRING }, "표준편차": { type: Type.STRING }, "상관계수": { type: Type.STRING }, "R제곱값": { type: Type.STRING } } } } },
                    "한계점_및_제언": { type: Type.OBJECT, properties: { "연구한계": { type: Type.ARRAY, items: { type: Type.STRING } }, "향후연구": { type: Type.STRING }, "실무개선방안": { type: Type.STRING } } },
                    "참고문헌_핵심": { type: Type.ARRAY, items: { type: Type.STRING } }
                }
            };
            
            const response: GenerateContentResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: PROMPT,
                config: {
                    responseMimeType: 'application/json',
                    responseSchema: responseSchema,
                }
            });

            const resultJson = JSON.parse(String(response.text).trim());
            setAnalysisResult(resultJson);

        } catch (e) {
            console.error("Analysis Error:", e);
            
            let detailedMessage = "알 수 없는 오류가 발생했습니다.";

            if (e instanceof Error) {
                 detailedMessage = e.message;
            } else if (typeof e === 'string') {
                detailedMessage = e;
            } else if (e && typeof e === 'object' && 'message' in e) {
                detailedMessage = String((e as { message: unknown }).message);
            }

            try {
                // The error message from the API might be a JSON string.
                const errorObj = JSON.parse(detailedMessage);
                if (errorObj?.error?.message) {
                    detailedMessage = errorObj.error.message;
                }
            } catch (jsonError) {
                // It's not a JSON string, so we'll just use the message as is.
            }

            if (detailedMessage.includes("API key not valid")) {
                detailedMessage = "API 키가 유효하지 않습니다. 애플리케이션의 환경 변수 설정을 확인해 주세요.";
            }

            setError(`분석 중 오류가 발생했습니다: ${detailedMessage}`);
        } finally {
            setIsLoading(false);
        }
    };
    
    const analysisSections = [
        { title: "논문 기본정보", key: "논문_기본정보" },
        { title: "연구 개요", key: "연구_개요" },
        { title: "건설업 적용성", key: "건설업_적용성" },
        { title: "중요한 문제점 분석", key: "중요한_문제점_분석" },
        { title: "데이터 정보", key: "데이터_정보" },
        { title: "방법론 상세", key: "방법론_상세" },
        { title: "핵심 수치결과", key: "핵심_수치결과" },
        { title: "한계점 및 제언", key: "한계점_및_제언" },
        { title: "핵심 참고문헌", key: "참고문헌_핵심" },
    ];


    return (
        <div className="app-container">
            <main className="dashboard">
                <section className="card header-card grid-col-span-2">
                    <h1>Danny의 논문 분석 AI</h1>
                    <p>건설 및 토목공학 분야의 PDF 논문을 업로드하여 AI 분석 결과를 확인하세요.</p>
                </section>

                <section className="card upload-card grid-col-span-2">
                     <h2>논문 업로드</h2>
                     <p>분석할 PDF 파일을 선택하고 '분석 시작' 버튼을 클릭하세요.</p>
                     <label htmlFor="file-upload" className="file-input-label">
                        PDF 파일 선택
                    </label>
                    <input
                        id="file-upload"
                        type="file"
                        accept="application/pdf"
                        onChange={handleFileChange}
                        aria-label="PDF 파일 업로드"
                    />
                    {fileName && <p className="file-name">선택된 파일: {fileName}</p>}
                    <button onClick={handleAnalyze} className="analyze-button" disabled={!file || isLoading} aria-busy={isLoading}>
                        {isLoading ? '분석 중...' : '분석 시작'}
                    </button>
                    
                    <div className="status-container">
                        {isLoading && <div className="loading-spinner" role="status" aria-label="로딩 중"></div>}
                        {error && <div className="error-message" role="alert">{error}</div>}
                    </div>
                </section>
                
                {analysisResult && (
                    <React.Fragment>
                        <h2 id="dashboard-title" className="dashboard-title grid-col-span-2">분석 결과 및 대시보드</h2>

                        <AnalysisCard title="요약" data={analysisResult.요약} className="grid-col-span-2" />
                        
                        {analysisSections.map((section, index) => {
                            const isLastItem = index === analysisSections.length - 1;
                            const isOddNumberOfItems = analysisSections.length % 2 !== 0;
                            const className = (isLastItem && isOddNumberOfItems) ? "grid-col-span-2" : "";

                            return (
                                <AnalysisCard
                                    key={section.key}
                                    title={section.title}
                                    data={analysisResult[section.key]}
                                    className={className}
                                />
                            );
                        })}
                    </React.Fragment>
                )}
            </main>
        </div>
    );
};

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
    <React.StrictMode>
        <App />
    </React.StrictMode>
);