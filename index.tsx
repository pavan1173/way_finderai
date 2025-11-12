import React, { useState, useEffect, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { GoogleGenAI, Type, Modality, Chat } from "@google/genai";

// Fix: Add types for the Web Speech API to the global window object to resolve TypeScript errors.
declare global {
    interface Window {
        SpeechRecognition: any;
        webkitSpeechRecognition: any;
    }
}

type PointOfInterest = {
    name: string;
    description: string;
    latitude: number;
    longitude: number;
    category: 'food' | 'sights' | 'stays' | string;
};

type Result = {
    location: string;
    latitude: number;
    longitude: number;
    pointsOfInterest: PointOfInterest[];
    description: string;
    thingsToKnow: string;
    sources: any[];
};

type ItineraryResult = {
    plan: string;
    sources: any[];
};

type HistoryItem = {
    id: number;
    type: 'photo' | 'manual';
    location: string;
    imageUrl?: string;
    latitude: number;
    longitude: number;
};

type ToolkitData = {
    phrases: string;
    packing: string;
    transport: string;
    safety: string;
    food: string;
    etiquette: string;
    weather: string;
};

type ChatMessage = {
    role: 'user' | 'model';
    text: string;
};

type LocalEvent = {
    name: string;
    date: string;
    description: string;
    link?: string;
};


const logoBase64 = 'data:image/svg+xml;base64,PHN2ZyB3aWR0aD0iNDgiIGhlaWdodD0iNDgiIHZpZXdCb3g9IjAgMCA0OCA0OCIgZmlsbD0ibm9uZSIgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48ZGVmcz48bGluZWFyR3JhZGllbnQgaWQ9ImxvZ29HcmFkaWVudCIgeDE9IjQ4IiB5MT0iMCIgeDI9IjAiIHkyPSI0OCI+PHN0b3Agb2Zmc2V0PSIwJSIgc3RvcC1jb2xvcj0iIzM2NzJGRiIvPjxzdG9wIG9mZnNldD0iMTAwJSIgc3RvcC1jb2xvcj0iIzAwNTJENCIvPjwvbGluZWFyR3JhZGllbnQ+PC9kZWZzPjxwYXRoIGQ9Ik0yNCA0QzEyLjk1IDQgNCAxMi45NSA0IDI0QzQgMzUuMDUgMTIuOTUgNDQgMjQgNDRDNDQuMDUgNDQgNDQgMzUuMDUgNDQgMjRDNDQgMTIuOTUgMzUuMDUgNCAyNCA0WiIgZmlsbD0iI0Y3RjlGQyIvPjxwYXRoIGQ9Ik0yMi41OCAzNS4xNUwzMi4xMiAxNS44OEMzMi40MyAxNS4yNiAzMS45OCAxNC41NyAzMS4zMyAxNC41N0gxNi42N0MxNi4wMiAxNC41NyAxNS41NyAxNS4yNiAxNS44OCAxNS44OEwyMi41OCAyOS40MlYzNS4xNVoiIGZpbGw9InVybCgjbG9nb0dyYWRpZW50KSIvPjxwYXRoIGQ9Ik0yNS40MiAxMi44NUwxNS44OCAzMi4xMkMxNS41NyAzMi43NCAxNi4wMiAzMy40MyAxNi42NyAzMy40M0gzMS4zM0MzMS45OCAzMy40MyAzMi40MyAzMi43NCAzMi4xMiAzMi4xMkwyNS40MiAxOC41OFYxMi44NVoiIGZpbGw9InVybCgjbG9nb0dyYWRpZW50KSIgb3BhY2l0eT0iMC42Ii8+PC9zdmc+';

const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });

const parseJsonFromMarkdown = (text: string, requiredKeys: string[] = []): any => {
    const match = text.match(/```(json)?\s*([\s\S]*?)\s*```/);
    const jsonString = match ? match[2] : text;
    try {
        if (!jsonString.trim().startsWith('{') && !jsonString.trim().startsWith('[')) {
             throw new Error("Response is not valid JSON.");
        }
        const parsed = JSON.parse(jsonString.trim());
        
        if (requiredKeys.length > 0) {
            for (const key of requiredKeys) {
                if (!(key in parsed)) {
                    throw new Error(`AI response is missing the required key: "${key}".`);
                }
            }
        }

        return parsed;
    } catch (e: any) {
        console.error("Failed to parse JSON:", e.message, "Raw text:", text);
        if (e.message.includes('missing the required key')) {
            throw new Error(`The AI's response was incomplete. ${e.message} Please try again.`);
        }
        throw new Error("Received an invalid format from the AI. The response could not be understood.");
    }
};


const commonCurrencies = ["USD", "EUR", "JPY", "GBP", "AUD", "CAD", "CHF", "CNY", "INR", "BRL", "RUB", "KRW", "SGD"];
const commonLanguages = ["English", "Spanish", "French", "German", "Mandarin", "Japanese", "Korean", "Italian", "Portuguese", "Russian"];


const App = () => {
    // Input state
    const [initialMode, setInitialMode] = useState<'photo' | 'manual'>('manual');
    const [manualFromLocation, setManualFromLocation] = useState<string>('');
    const [currentManualToLocation, setCurrentManualToLocation] = useState<string>('');
    const [manualToLocations, setManualToLocations] = useState<string[]>([]);
    const [image, setImage] = useState<File | null>(null);
    const [imageUrl, setImageUrl] = useState<string | null>(null);

    // Core app state
    const [isLoading, setIsLoading] = useState<boolean>(false);
    const [loadingMessage, setLoadingMessage] = useState<string>('');
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<Result | null>(null);
    const [heroImageUrl, setHeroImageUrl] = useState<string | null>(null);
    const [userLocation, setUserLocation] = useState<{ latitude: number, longitude: number } | null>(null);
    const [isThinkingMode, setIsThinkingMode] = useState<boolean>(false);
    const [activeTab, setActiveTab] = useState<'about' | 'events' | 'know' | 'toolkit' | 'sources'>('about');
    const [searchHistory, setSearchHistory] = useState<HistoryItem[]>([]);
    const [isHistoryVisible, setIsHistoryVisible] = useState<boolean>(false);

    // Trip planning state
    const [isTripPlannerVisible, setIsTripPlannerVisible] = useState<boolean>(false);
    const [tripDays, setTripDays] = useState<number>(3);
    const [tripFromLocation, setTripFromLocation] = useState<string>('');
    const [tripTheme, setTripTheme] = useState<'Default' | 'Adventure' | 'Relaxation' | 'Cultural'>('Default');
    const [isPlanningTrip, setIsPlanningTrip] = useState<boolean>(false);
    const [itinerary, setItinerary] = useState<ItineraryResult | null>(null);
    const [planTripError, setPlanTripError] = useState<string | null>(null);

    // Interactive map state
    const [mapQuery, setMapQuery] = useState<string>('');
    const [selectedPOI, setSelectedPOI] = useState<PointOfInterest | null>(null);
    const [mapType, setMapType] = useState<'roadmap' | 'satellite'>('roadmap');
    const [poiFilter, setPoiFilter] = useState<'all' | 'food' | 'sights' | 'stays'>('all');
    const [mapZoom, setMapZoom] = useState(15);
    const poiRefs = useRef<{ [key: string]: HTMLDivElement | null }>({});


    // Traveler's Toolkit State
    const [currencyAmount, setCurrencyAmount] = useState('10');
    const [currencyFrom, setCurrencyFrom] = useState('USD');
    const [currencyTo, setCurrencyTo] = useState('EUR');
    const [currencyResult, setCurrencyResult] = useState<string | null>(null);
    const [isLoadingCurrency, setIsLoadingCurrency] = useState(false);
    const [budgetStyle, setBudgetStyle] = useState('Mid-Range');
    const [budgetPeople, setBudgetPeople] = useState('1');
    const [budgetResult, setBudgetResult] = useState<string | null>(null);
    const [isLoadingBudget, setIsLoadingBudget] = useState(false);
    const [toolkitData, setToolkitData] = useState<ToolkitData | null>(null);
    const [isLoadingToolkitData, setIsLoadingToolkitData] = useState<boolean>(false);
    const [toolkitError, setToolkitError] = useState<string | null>(null);
    const [activeAccordion, setActiveAccordion] = useState<string | null>(null);
    const [translateText, setTranslateText] = useState('');
    const [translateToLang, setTranslateToLang] = useState('Spanish');
    const [translationResult, setTranslationResult] = useState<string | null>(null);
    const [isTranslating, setIsTranslating] = useState(false);

    // Know Before You Go State
    const [travelAlerts, setTravelAlerts] = useState<string | null>(null);
    const [isLoadingAlerts, setIsLoadingAlerts] = useState(false);
    const [isAlertBannerVisible, setIsAlertBannerVisible] = useState<boolean>(true);
    
    // Events Tab State
    const [localEvents, setLocalEvents] = useState<LocalEvent[] | null>(null);
    const [isLoadingEvents, setIsLoadingEvents] = useState(false);

    // Feedback and Share state
    const [locationRating, setLocationRating] = useState<'up' | 'down' | null>(null);
    const [tripRating, setTripRating] = useState<'up' | 'down' | null>(null);
    const [shareConfirmation, setShareConfirmation] = useState<string | null>(null);

    // Voice Input State
    const [isListening, setIsListening] = useState<boolean>(false);
    const [voiceInputError, setVoiceInputError] = useState<string | null>(null);
    const recognitionRef = useRef<any>(null);

    // Follow-up Chat State
    const [chatSession, setChatSession] = useState<Chat | null>(null);
    const [chatHistory, setChatHistory] = useState<ChatMessage[]>([]);
    const [currentChatMessage, setCurrentChatMessage] = useState('');
    const [isChatLoading, setIsChatLoading] = useState(false);
    const chatContainerRef = useRef<HTMLDivElement>(null);

    // Voice Tour Guide State
    const [isSpeaking, setIsSpeaking] = useState<boolean>(false);
    const [speakingTextId, setSpeakingTextId] = useState<string | null>(null);


    useEffect(() => {
        navigator.geolocation.getCurrentPosition(
            (position) => {
                setUserLocation({
                    latitude: position.coords.latitude,
                    longitude: position.coords.longitude,
                });
            },
            () => {
                console.warn('Geolocation permission denied. Proceeding without user location.');
            }
        );
        
        try {
            const storedHistory = localStorage.getItem('wayfinder_history');
            if (storedHistory) {
                setSearchHistory(JSON.parse(storedHistory));
            }
        } catch (e) {
            console.error("Failed to load search history:", e);
            localStorage.removeItem('wayfinder_history');
        }
    }, []);

    useEffect(() => {
        if (selectedPOI) {
            setMapQuery(`${selectedPOI.latitude},${selectedPOI.longitude}`);
            setMapZoom(17);
        } else if (result) {
            setMapQuery(`${result.latitude},${result.longitude}`);
            setMapZoom(15);
        }
    }, [result, selectedPOI]);
    
    useEffect(() => {
        if (selectedPOI && poiRefs.current[selectedPOI.name]) {
            poiRefs.current[selectedPOI.name]?.scrollIntoView({
                behavior: 'smooth',
                block: 'nearest',
            });
        }
    }, [selectedPOI]);

    useEffect(() => {
        if (activeTab === 'toolkit' && result?.location && !toolkitData && !isLoadingToolkitData && !toolkitError) {
            fetchToolkitData();
        }
        if (activeTab === 'events' && result?.location && !localEvents && !isLoadingEvents) {
            fetchLocalEvents();
        }
    }, [activeTab, result?.location]);

    useEffect(() => {
        if (chatContainerRef.current) {
            chatContainerRef.current.scrollTop = chatContainerRef.current.scrollHeight;
        }
    }, [chatHistory]);

    useEffect(() => {
        // Cleanup function to stop speech synthesis when component unmounts or result changes
        return () => {
            if (speechSynthesis.speaking) {
                speechSynthesis.cancel();
                setIsSpeaking(false);
                setSpeakingTextId(null);
            }
        };
    }, [result]);

    const fileToGenerativePart = async (file: File) => {
        const base64EncodedDataPromise = new Promise<string>((resolve) => {
            const reader = new FileReader();
            reader.onloadend = () => resolve((reader.result as string).split(',')[1]);
            reader.readAsDataURL(file);
        });
        return {
            inlineData: { data: await base64EncodedDataPromise, mimeType: file.type },
        };
    };
    
    const resetState = (preserveInputs = false) => {
        setResult(null);
        setError(null);
        setItinerary(null);
        setIsTripPlannerVisible(false);
        setMapQuery('');
        setSelectedPOI(null);
        setLocationRating(null);
        setTripRating(null);
        setActiveTab('about');
        setTravelAlerts(null);
        setIsAlertBannerVisible(true);
        setCurrencyResult(null);
        setBudgetResult(null);
        setToolkitData(null);
        setToolkitError(null);
        setActiveAccordion(null);
        setPoiFilter('all');
        setVoiceInputError(null);
        setLocalEvents(null);
        setChatSession(null);
        setChatHistory([]);
        setCurrentChatMessage('');
        setHeroImageUrl(null);
        if(isListening) {
            recognitionRef.current?.stop();
            setIsListening(false);
        }
        if (speechSynthesis.speaking) {
            speechSynthesis.cancel();
        }
        setIsSpeaking(false);
        setSpeakingTextId(null);
        if (!preserveInputs) {
            setManualFromLocation('');
            setTripFromLocation('');
            setTripTheme('Default');
            setCurrentManualToLocation('');
            setManualToLocations([]);
            setImage(null);
            setImageUrl(null);
        }
    };

    const handleImageChange = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (file) {
            setImage(file);
            setImageUrl(URL.createObjectURL(file));
            setError(null);
        }
    };
    
    const saveToHistory = (newItem: Omit<HistoryItem, 'id'>) => {
        setSearchHistory(prevHistory => {
            const filteredHistory = prevHistory.filter(item => item.location.toLowerCase() !== newItem.location.toLowerCase());
            const updatedHistory = [{ ...newItem, id: Date.now() }, ...filteredHistory].slice(0, 10);
            localStorage.setItem('wayfinder_history', JSON.stringify(updatedHistory));
            return updatedHistory;
        });
    };

    const fetchTravelAlerts = async (location: string): Promise<string> => {
        try {
            const prompt = `In a single, concise sentence, summarize any critical travel alerts, advisories, or safety warnings for a tourist visiting "${location}" right now. If there are no notable alerts, respond with only the sentence: "No significant travel alerts found at this time."`;
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: {
                    tools: [{ googleSearch: {} }],
                },
            });
            return response.text;
        } catch (e) {
            console.error("Error fetching travel alerts:", e);
            return "Error: Could not fetch travel alerts. The service may be unavailable.";
        }
    };

    const fetchLocationDetails = async (locationData: {location: string, latitude: number, longitude: number}) => {
        try {
            setMapQuery(`${locationData.latitude},${locationData.longitude}`);
           
            setLoadingMessage('Finding points of interest...');
            const poiPrompt = `Provide a JSON object with a key "pointsOfInterest". This key should contain an array of 12 interesting points of interest near ${locationData.location}, ensuring a good mix of categories including at least two 'stays'. For each, give "name", "description" (a short, compelling sentence), "latitude", "longitude", and a "category" from one of the following: "food", "sights", "stays".`;
            const poiResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: poiPrompt,
                // Note: responseMimeType and responseSchema are not allowed with googleMaps tool.
                config: {
                    tools: [{ googleMaps: {} }],
                    ...(userLocation && { toolConfig: { retrievalConfig: { latLng: userLocation } } }),
                },
            });
            const poiData = parseJsonFromMarkdown(poiResponse.text, ['pointsOfInterest']);
            const pointsOfInterest = poiData.pointsOfInterest;
            
            setLoadingMessage('Gathering travel details...');
            const modelName = isThinkingMode ? 'gemini-2.5-pro' : 'gemini-2.5-flash';
            const commonConfig: any = {
                tools: [{ googleMaps: {} }, { googleSearch: {} }],
                ...(userLocation && { toolConfig: { retrievalConfig: { latLng: userLocation } } }),
                ...(isThinkingMode && { thinkingConfig: { thinkingBudget: 32768 } }),
            };

            const detailsPrompt = `Provide a very short, single-paragraph summary for a tourist visiting "${locationData.location}". Keep it concise and engaging, capturing only the absolute essence of the place.`;
            const detailsPromise = ai.models.generateContent({ model: modelName, contents: detailsPrompt, config: commonConfig });

            const thingsToKnowPrompt = `For a tourist visiting "${locationData.location}", provide a concise, single-paragraph summary of essential "Things to Know Before You Go". Cover the most critical tips like currency, local customs, and safety advice in a brief, easy-to-read format.`;
            const thingsToKnowPromise = ai.models.generateContent({ model: modelName, contents: thingsToKnowPrompt, config: commonConfig });
            
            const travelAlertsPromise = fetchTravelAlerts(locationData.location);

            const [detailsResponse, thingsToKnowResponse, initialTravelAlerts] = await Promise.all([
                detailsPromise,
                thingsToKnowPromise,
                travelAlertsPromise
            ]);
            
            setTravelAlerts(initialTravelAlerts);

            const sources = [...(detailsResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || []), ...(thingsToKnowResponse.candidates?.[0]?.groundingMetadata?.groundingChunks || [])];
            const uniqueSources = Array.from(new Map(sources.map(item => [item.web?.uri || item.maps?.uri, item])).values());

            setResult({
                location: locationData.location, latitude: locationData.latitude, longitude: locationData.longitude,
                pointsOfInterest: pointsOfInterest || [], description: detailsResponse.text,
                thingsToKnow: thingsToKnowResponse.text, sources: uniqueSources,
            });

            const newChat = ai.chats.create({
                model: 'gemini-2.5-flash',
                config: {
                    systemInstruction: `You are a helpful travel assistant focused on the location: ${locationData.location}. Answer the user's questions concisely based on this location.`,
                },
            });
            setChatSession(newChat);

        } catch (e: any) {
            setError(`Failed to fetch location details. ${e.message || 'The AI service may be temporarily unavailable.'}`);
            throw e; 
        }
    };
    
    const handlePhotoSubmit = async () => {
        if (!image) { setError("Please upload an image first."); return; }
        setIsLoading(true);
        setLoadingMessage('Identifying location...');
        resetState(true);
        try {
            const imagePart = await fileToGenerativePart(image);
            const dataUrl = `data:${image.type};base64,${imagePart.inlineData.data}`;
            
            const locationPrompt = `Analyze this image to identify the specific tourist location. Focus on background details.

Your entire response must be ONLY a raw JSON object, without any other text or markdown formatting.

If a location is identified, use this structure:
{
  "location": "Place, City, Country",
  "latitude": 37.9300,
  "longitude": 20.6970
}

If you cannot identify the location, use this structure:
{
  "error": "Reason why the location could not be identified."
}`;

            const modelName = isThinkingMode ? 'gemini-2.5-pro' : 'gemini-2.5-flash';
            const locationResponse = await ai.models.generateContent({
                model: modelName, contents: { parts: [imagePart, { text: locationPrompt }] },
                config: {
                    responseMimeType: "application/json",
                },
            });
            const locationData = parseJsonFromMarkdown(locationResponse.text);
            if (locationData.error || !locationData.location) {
                throw new Error(locationData.error || "Could not identify the location from the photo. Please try a clearer image of a landmark.");
            }
            
            setHeroImageUrl(dataUrl);
            await fetchLocationDetails(locationData);

            saveToHistory({
                type: 'photo',
                location: locationData.location,
                imageUrl: dataUrl,
                latitude: locationData.latitude,
                longitude: locationData.longitude,
            });

        } catch (e: any) {
            setError(`Failed to analyze the image. ${e.message || 'Please check your connection or try a different image.'}`);
        } finally {
            setIsLoading(false);
        }
    };
    
    const handleAddDestination = () => {
        if (currentManualToLocation.trim() && !manualToLocations.includes(currentManualToLocation.trim())) {
            setManualToLocations([...manualToLocations, currentManualToLocation.trim()]);
            setCurrentManualToLocation('');
        }
    };
    
    const handleRemoveDestination = (locationToRemove: string) => {
        setManualToLocations(manualToLocations.filter(loc => loc !== locationToRemove));
    };

    const handleManualSubmit = async () => {
        if (manualToLocations.length === 0) { setError("Please enter at least one destination."); return; }
        const primaryLocation = manualToLocations[0];
        setIsLoading(true);
        setLoadingMessage(`Finding "${primaryLocation}"...`);
        resetState(true);
        try {
            const locationPrompt = `Based on the user query "${primaryLocation}", identify the primary location. Provide a JSON object with "location" (the full name, e.g., "Paris, France"), "latitude", and "longitude". If you cannot determine a location, return an object with an "error" key.`;
            const locationResponse = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: locationPrompt,
                config: {
                    tools: [{ googleMaps: {} }, { googleSearch: {} }],
                }
            });
            const locationData = parseJsonFromMarkdown(locationResponse.text);
            if (locationData.error || !locationData.location) {
                throw new Error(locationData.error || `Could not find the location: "${primaryLocation}". Please be more specific.`);
            }
            
            setLoadingMessage('Generating a stunning view...');
            const imageGenerationPrompt = `A stunning, high-quality, photorealistic, and inviting photograph of "${locationData.location}". The image should look like a professional travel photo, capturing the essence of the place.`;
            const imageResponse = await ai.models.generateImages({
                model: 'imagen-4.0-generate-001',
                prompt: imageGenerationPrompt,
                config: {
                    numberOfImages: 1,
                    outputMimeType: 'image/jpeg',
                    aspectRatio: '16:9',
                },
            });

            const base64ImageBytes = imageResponse?.generatedImages?.[0]?.image?.imageBytes;
            if (base64ImageBytes) {
                const imageUrl = `data:image/jpeg;base64,${base64ImageBytes}`;
                setHeroImageUrl(imageUrl);
            } else {
                throw new Error("Could not generate a preview image for the location.");
            }
            
            await fetchLocationDetails(locationData);
            
            saveToHistory({
                type: 'manual',
                location: locationData.location,
                latitude: locationData.latitude,
                longitude: locationData.longitude,
            });

            setTripFromLocation(manualFromLocation);
        } catch (e: any) {
             setError(`Could not find "${primaryLocation}". ${e.message || 'Please be more specific or check your spelling.'}`);
        } finally {
            setIsLoading(false);
        }
    };

    const handleVoiceInputToggle = () => {
        if (isListening) {
            recognitionRef.current?.stop();
            setIsListening(false);
            return;
        }

        const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
        if (!SpeechRecognition) {
            setVoiceInputError("Voice recognition is not supported by your browser.");
            return;
        }

        const recognition = new SpeechRecognition();
        recognitionRef.current = recognition;

        recognition.continuous = false;
        recognition.interimResults = false;
        recognition.lang = 'en-US';

        recognition.onstart = () => {
            setIsListening(true);
            setVoiceInputError(null);
        };

        recognition.onend = () => {
            setIsListening(false);
        };

        recognition.onerror = (event: any) => {
            if (event.error === 'not-allowed') {
                setVoiceInputError("Microphone permission denied. Please allow access in browser settings.");
            } else {
                 setVoiceInputError(`Voice recognition error: ${event.error}`);
            }
            setIsListening(false);
        };

        recognition.onresult = (event: any) => {
            const transcript = event.results[0][0].transcript;
            setCurrentManualToLocation(transcript);
        };

        recognition.start();
    };

    const handleSpeak = (text: string, id: string) => {
        if (!window.speechSynthesis) {
            setError("Sorry, your browser does not support the Web Speech API for voice features.");
            return;
        }
    
        if (speechSynthesis.speaking && speakingTextId === id) {
            speechSynthesis.cancel();
            return;
        }
    
        if (speechSynthesis.speaking) {
            speechSynthesis.cancel();
        }
    
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.onstart = () => {
            setIsSpeaking(true);
            setSpeakingTextId(id);
        };
        utterance.onend = () => {
            setIsSpeaking(false);
            setSpeakingTextId(null);
        };
        utterance.onerror = (e: SpeechSynthesisErrorEvent) => {
            // Fix: Log the specific error code instead of the entire event object to avoid "[object Object]".
            console.error("Speech synthesis error:", e.error);
            setIsSpeaking(false);
            setSpeakingTextId(null);
    
            const errorReason = e.error || 'Unknown error';
    
            if (errorReason === 'canceled') {
                return;
            }
    
            // Fix: Provide a more user-friendly message for the UI.
            const friendlyMessage = `Speech synthesis failed: ${errorReason.replace(/-/g, ' ')}.`;
            setError(friendlyMessage);
        };
    
        speechSynthesis.speak(utterance);
    };
    
    const handleGenerateItinerary = async () => {
        if (!result) return;
        setIsPlanningTrip(true);
        setPlanTripError(null);
        setItinerary(null);
        try {
            const fromClause = tripFromLocation ? `starting from "${tripFromLocation}" to` : 'for';
            const themeClause = tripTheme !== 'Default' ? `The itinerary should focus on a '${tripTheme}' theme, suggesting activities and places that match this style.` : '';
            const multiLocationClause = manualToLocations.length > 1 ? `The plan should primarily focus on ${result.location}, but also include suggestions for visiting the other desired locations: ${manualToLocations.slice(1).join(', ')}.` : '';
            const prompt = `Create a detailed ${tripDays}-day travel itinerary ${fromClause} "${result.location}". For each day, suggest morning, afternoon, and evening activities, specific places to visit, and recommendations for hotels and restaurants. ${themeClause} ${multiLocationClause} Structure as Markdown with headings for each day. If a starting location is provided, consider travel time on the first day.`;
            
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-pro',
                contents: prompt,
                config: {
                    tools: [{ googleMaps: {} }, { googleSearch: {} }],
                    ...(userLocation && { toolConfig: { retrievalConfig: { latLng: userLocation } } }),
                    thinkingConfig: { thinkingBudget: 32768 }
                },
            });
            setItinerary({
                plan: response.text,
                sources: response.candidates?.[0]?.groundingMetadata?.groundingChunks || []
            });
        } catch (e: any) {
            setPlanTripError(`Sorry, we couldn't generate an itinerary. ${e.message || 'The AI might be busy or the request was too complex.'}`);
        } finally {
            setIsPlanningTrip(false);
        }
    };

    const handleManualFetchTravelAlerts = async () => {
        if (!result) return;
        setIsLoadingAlerts(true);
        setTravelAlerts(null);
        const alerts = await fetchTravelAlerts(result.location);
        setTravelAlerts(alerts);
        setIsLoadingAlerts(false);
    };

    const fetchLocalEvents = async () => {
        if (!result) return;
        setIsLoadingEvents(true);
        setLocalEvents(null);
        try {
            const prompt = `Find notable local events, festivals, or concerts happening in or near "${result.location}" for the upcoming month. Respond with ONLY a single JSON object with a key "events" which is an array of up to 7 events. Each event object should have "name", "date", "description", and "link" (if available). If no events are found, return an object with an empty "events" array.`;
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: {
                    // Fix: Removed `responseMimeType` as it's not compatible with `tools`.
                    // The prompt already requests JSON, and the parser can handle the text response.
                    tools: [{ googleSearch: {} }],
                },
            });
            const eventData = parseJsonFromMarkdown(response.text, ['events']);
            setLocalEvents(eventData.events);
        } catch (e: any) {
            console.error("Error fetching local events:", e);
            setLocalEvents([]);
        } finally {
            setIsLoadingEvents(false);
        }
    };

    const handleTranslate = async () => {
        if (!translateText.trim()) return;
        setIsTranslating(true);
        setTranslationResult(null);
        try {
            const prompt = `Translate the following text to ${translateToLang}: "${translateText}". Provide only the translation.`;
            const response = await ai.models.generateContent({ model: 'gemini-2.5-flash', contents: prompt });
            setTranslationResult(response.text);
        } catch (e) {
            setTranslationResult("Error: Could not translate.");
        } finally {
            setIsTranslating(false);
        }
    };

    const handleFollowUpSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!currentChatMessage.trim() || !chatSession || isChatLoading) return;

        const userMessage = currentChatMessage;
        const newHistory: ChatMessage[] = [...chatHistory, { role: 'user', text: userMessage }];
        setChatHistory(newHistory);
        setCurrentChatMessage('');
        setIsChatLoading(true);

        try {
            const response = await chatSession.sendMessage({ message: userMessage });
            setChatHistory([...newHistory, { role: 'model', text: response.text }]);
        } catch (e: any) {
            setChatHistory([...newHistory, { role: 'model', text: `Sorry, I encountered an error. ${e.message}` }]);
        } finally {
            setIsChatLoading(false);
        }
    };
    
    const handleCurrencyConversion = async () => {
        if (!result || !currencyAmount || !currencyFrom || !currencyTo) return;
        setIsLoadingCurrency(true);
        setCurrencyResult(null);
        try {
            const prompt = `Convert ${currencyAmount} ${currencyFrom} to ${currencyTo}. Provide only the converted numerical value and the currency code, like "123.45 EUR". Use today's exchange rates.`;
            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: { tools: [{ googleSearch: {} }] }
            });
            setCurrencyResult(response.text);
        } catch(e) {
            setCurrencyResult("Error fetching rate.");
        } finally {
            setIsLoadingCurrency(false);
        }
    };
    
    const handleEstimateBudget = async () => {
        if (!result) return;
        setIsLoadingBudget(true);
        setBudgetResult(null);
        try {
            const prompt = `Provide a simple estimated daily budget for ${budgetPeople} person(s) traveling in a "${budgetStyle}" style in ${result.location}. Give a total amount in the local currency and in USD. Format as markdown.`;
             const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: { tools: [{ googleSearch: {} }] }
            });
            setBudgetResult(response.text);
        } catch(e) {
            setBudgetResult("Error: Could not estimate budget.");
        } finally {
            setIsLoadingBudget(false);
        }
    };

    const fetchToolkitData = async () => {
        if (!result) return;
        setIsLoadingToolkitData(true);
        setToolkitData(null);
        setToolkitError(null);
        try {
            const prompt = `For a tourist in "${result.location}", provide a comprehensive traveler's toolkit. Respond with ONLY a single JSON object inside a markdown code block. The object must have the following keys: "weather", "phrases", "packing", "transport", "safety", "food", "etiquette".
- "weather": A summary of the current weather and climate.
- "phrases": A markdown table of 5-7 essential local phrases with phonetic pronunciation and English translation.
- "packing": A concise markdown list for packing, considering the current season.
- "transport": A brief summary of local transport options.
- "safety": A markdown list of the most important safety tips.
- "food": A markdown list of 5 must-try local foods with brief descriptions.
- "etiquette": A short paragraph on key cultural etiquette.
Keep all descriptions brief, practical, and to the point.`;

            const response = await ai.models.generateContent({
                model: 'gemini-2.5-flash',
                contents: prompt,
                config: {
                    tools: [{ googleSearch: {} }],
                }
            });
            const data = parseJsonFromMarkdown(response.text, ["weather", "phrases", "packing", "transport", "safety", "food", "etiquette"]);
            setToolkitData(data);
        } catch (e: any) {
            const errorMessage = e.message || "Could not fetch toolkit information. The AI service might be unavailable.";
            setToolkitError(`Failed to build your toolkit. ${errorMessage}`);
            console.error("Failed to fetch toolkit data:", e);
        } finally {
            setIsLoadingToolkitData(false);
        }
    };


    const handleNearbySearch = (query: string) => {
        if(result) {
            setSelectedPOI(null);
            setMapQuery(query);
        }
    };

    const handleGetDirections = (lat: number, lon: number) => {
        const destination = `${lat},${lon}`;
        const origin = userLocation ? `${userLocation.latitude},${userLocation.longitude}` : '';
        const url = `https://www.google.com/maps/dir/?api=1&destination=${destination}${origin ? `&origin=${origin}` : ''}`;
        window.open(url, '_blank', 'noopener,noreferrer');
    };

    const handleRating = (type: 'location' | 'trip', rating: 'up' | 'down') => {
        if (type === 'location') {
            setLocationRating(rating);
        } else {
            setTripRating(rating);
        }
    };

    const handleShare = async (type: 'location' | 'itinerary') => {
        if (!result) return;

        let shareData: { title: string; text: string; url?: string } = { title: '', text: '' };

        if (type === 'location') {
            shareData = {
                title: `Explore ${result.location} with Wayfinder AI`,
                text: `I found this amazing place, ${result.location}, using Wayfinder AI. Check it out!`,
                url: `https://www.google.com/maps/search/?api=1&query=${result.latitude},${result.longitude}`
            };
        } else if (type === 'itinerary' && itinerary) {
            shareData = {
                title: `My ${tripDays}-day Itinerary for ${result.location}`,
                text: `Here's my travel plan for ${result.location} generated by Wayfinder AI:\n\n${itinerary.plan}`
            };
        } else {
            return; // Nothing to share
        }

        try {
            if (navigator.share) {
                await navigator.share(shareData);
            } else {
                // Fallback to clipboard
                const contentToCopy = shareData.url || shareData.text;
                await navigator.clipboard.writeText(contentToCopy);
                const message = shareData.url ? 'Link copied to clipboard!' : 'Itinerary copied to clipboard!';
                setShareConfirmation(message);
                setTimeout(() => setShareConfirmation(null), 3000);
            }
        } catch (error) {
            console.error('Error sharing:', error);
            // Fallback for failed share attempt
            const contentToCopy = shareData.url || shareData.text;
            await navigator.clipboard.writeText(contentToCopy);
            const message = shareData.url ? 'Link copied to clipboard!' : 'Itinerary copied to clipboard!';
            setShareConfirmation(message);
            setTimeout(() => setShareConfirmation(null), 3000);
        }
    };

    const handleHistoryClick = async (item: HistoryItem) => {
        if (isLoading) return;
        setIsLoading(true);
        setLoadingMessage(`Revisiting "${item.location}"...`);
        resetState();
        setImageUrl(item.imageUrl || null);
        setInitialMode(item.type);
        setIsHistoryVisible(false);

        try {
            if (item.type === 'photo' && item.imageUrl) {
                 setHeroImageUrl(item.imageUrl);
            } else if (item.type === 'manual') {
                setLoadingMessage('Generating a stunning view...');
                const imageGenerationPrompt = `A stunning, high-quality, photorealistic, and inviting photograph of "${item.location}". The image should look like a professional travel photo, capturing the essence of the place.`;
                const imageResponse = await ai.models.generateImages({
                    model: 'imagen-4.0-generate-001',
                    prompt: imageGenerationPrompt,
                    config: { numberOfImages: 1, outputMimeType: 'image/jpeg', aspectRatio: '16:9' },
                });
                const base64ImageBytes = imageResponse?.generatedImages?.[0]?.image?.imageBytes;
                if (base64ImageBytes) {
                    setHeroImageUrl(`data:image/jpeg;base64,${base64ImageBytes}`);
                }
            }
            await fetchLocationDetails({
                location: item.location,
                latitude: item.latitude,
                longitude: item.longitude
            });
             if(item.type === 'manual') {
                setManualToLocations([item.location]);
            }
        } catch (e: any) {
            setError(e.message || `An error occurred while searching for "${item.location}".`);
        } finally {
            setIsLoading(false);
        }
    };
    
    const handleClearHistory = () => {
        setSearchHistory([]);
        localStorage.removeItem('wayfinder_history');
    };
    
    const handleRecenterMap = () => {
        if (result) {
            setSelectedPOI(null);
        }
    };


    const renderMarkdown = (text: string) => {
        if (!text) return '';
        const html = text
            .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
            .replace(/\*(.*?)\*/g, '<em>$1</em>')
            .replace(/^### (.*$)/gim, '<h3>$1</h3>')
            .replace(/^## (.*$)/gim, '<h2>$1</h2>')
            .replace(/^# (.*$)/gim, '<h1>$1</h1>')
            .replace(/^- (.*$)/gim, '<li>$1</li>')
            .replace(/(<li>.*<\/li>)/gs, '<ul>$1</ul>')
            .replace(/<\/ul>\s*<ul>/gs, '')
            .replace(/\| --- \|/g, ' | ') // Clean up header separator
            .replace(/\|(.*?)\|/g, '</td><td>') 
            .replace(/<td>\s*---+\s*<\/td>/g, '</td></tr><tr><td>')
            .replace(/^\|/gm, '<tr><td>')
            .replace(/\|$/gm, '</td></tr>')
            .replace(/(<\/tr>)/g, '$1\n')
            .replace(/((<tr><td>.*?<\/tr>\n)+)/g, '<table><tbody>$1</tbody></table>')
            .replace(/\n\n/g, '<p>') 
            .replace(/\n/g, '<br />');
        return html;
    };
    
    const isPrimaryButtonDisabled = isLoading || (initialMode === 'photo' && !image) || (initialMode === 'manual' && manualToLocations.length === 0);

    const toolkitItems = [
        { key: 'weather', title: 'Weather', icon: <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/></svg> },
        { key: 'phrases', title: 'Key Phrases', icon: <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="m7 2 3 5"/><path d="m14 18 5 3-1-4-4-3-5 3 1 4 4 3z"/></svg> },
        { key: 'packing', title: 'Packing List', icon: <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M16 20V4a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/><path d="M2 20h20"/><path d="M14 14V8h-4v6"/></svg> },
        { key: 'transport', title: 'Transport', icon: <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-1.1-.9-2-2-2H3c-1.1 0-2 .9-2 2v3c0 .6.4 1 1 1h2"/><path d="M19 17H5v-5a7 7 0 0 1 14 0v5z"/><circle cx="8" cy="17" r="2"/><circle cx="16" cy="17" r="2"/></svg> },
        { key: 'safety', title: 'Safety Tips', icon: <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> },
        { key: 'food', title: 'Must-Try Food', icon: <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Z"/></svg> },
        { key: 'etiquette', title: 'Etiquette', icon: <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z"/><path d="M18 18a6 6 0 0 0-12 0"/></svg> },
    ];
    
    const exploreCategories = [
        { title: "Restaurants", query: "Restaurants", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Z"/></svg> },
        { title: "Sights", query: "Tourist Attractions", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10 7Z"/><circle cx="12" cy="12" r="3"/></svg> },
        { title: "Cafes", query: "Cafes", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg> },
        { title: "Shopping", query: "Shopping", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><line x1="3" y1="6" x2="21" y2="6"/><path d="M16 10a4 4 0 0 1-8 0"/></svg> },
        { title: "Hotels", query: "Hotels", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 21v-2a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v2"/><circle cx="12" cy="10" r="4"/><path d="M12 2v2"/><path d="M19 5 17 7"/><path d="m5 5 2 2"/></svg> },
        { title: "Entertainment", query: "Entertainment", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m16 6 4 4-10 10H6v-4Z"/><path d="m17.5 2.5-1.5 1.5"/></svg> },
        { title: "Adventure", query: "Adventure Sports", icon: <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m8 3 4 8 5-5 5 15H2L8 3z"/></svg> },
    ];

    const filteredPois = result?.pointsOfInterest.filter(poi => 
        poiFilter === 'all' || poi.category === poiFilter
    ) || [];


    return (
        <div style={styles.appWrapper}>
            <div style={styles.contentWrapper}>
                {!result ? (
                    <div style={styles.homeContainer}>
                        <div style={styles.heroSection}>
                            <div style={{display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '1rem', marginBottom: '1rem'}}>
                                <img src={logoBase64} alt="Wayfinder AI Logo" style={styles.logo} />
                                <h1 style={styles.appName} className="gradient-text">Wayfinder AI</h1>
                            </div>
                            <p style={styles.heroSubtitle}>Your intelligent travel companion.</p>
                            <p style={styles.heroDescription}>
                                Snap a photo or type a destination to instantly get travel insights, points of interest, and a personalized itinerary. Discover the world, effortlessly.
                            </p>
                        </div>
                        <div style={{...styles.card, animation: 'fadeInUp 0.6s ease-out both'}}>
                            <main>
                                <div style={styles.initialModeSelector}>
                                    <button 
                                        style={initialMode === 'photo' ? styles.initialModeButtonActive : styles.initialModeButton} 
                                        onClick={() => { setInitialMode('photo'); resetState(true); }}>
                                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                                        From Photo
                                    </button>
                                    <button 
                                        style={initialMode === 'manual' ? styles.initialModeButtonActive : styles.initialModeButton} 
                                        onClick={() => { setInitialMode('manual'); resetState(true); }}>
                                        <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21.5 13.6a2.4 2.4 0 0 0-2.9 0L6 21.2a2.4 2.4 0 0 0 0 3.4l1.4 1.4a2.4 2.4 0 0 0 3.4 0L21.5 15a2.4 2.4 0 0 0 0-1.4z"/><path d="m18 11 2-2a2.4 2.4 0 0 0 0-3.4L18.6.2a2.4 2.4 0 0 0-3.4 0l-2 2"/><path d="m15 14 3.4-3.4"/><path d="M9 8 5.6 4.6"/></svg>
                                        Plan Manually
                                    </button>
                                </div>
                                {initialMode === 'photo' ? (
                                    <>
                                        <label htmlFor="file-upload" style={styles.uploadArea}>
                                            {imageUrl ? (
                                                <img src={imageUrl} alt="Uploaded preview" style={styles.previewImage} />
                                            ) : (
                                                <div style={styles.uploadPlaceholder}>
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ color: 'var(--color-primary)' }}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" x2="12" y1="3" y2="15"/></svg>
                                                    <span style={styles.uploadText}>
                                                        <strong style={{color: 'var(--text-primary)'}}>Click to upload a photo</strong>
                                                        <br/>
                                                        <span style={{fontSize: '0.9rem'}}>to discover a location</span>
                                                    </span>
                                                </div>
                                            )}
                                        </label>
                                        <input id="file-upload" type="file" accept="image/*" onChange={handleImageChange} style={{ display: 'none' }} />
                                    </>
                                ) : (
                                    <div style={styles.manualInputContainer}>
                                        <div style={{...styles.inputGroup, padding: '0 0.5rem'}}>
                                            <label htmlFor="manual-from" style={styles.inputLabel}>From (Optional)</label>
                                            <input
                                                id="manual-from"
                                                type="text"
                                                value={manualFromLocation}
                                                onChange={(e) => setManualFromLocation(e.target.value)}
                                                placeholder="Your starting city"
                                                style={styles.textInput}
                                            />
                                        </div>
                                        <div style={{...styles.inputGroup, padding: '0 0.5rem'}}>
                                            <label htmlFor="manual-to" style={styles.inputLabel}>To</label>
                                            <div style={styles.destinationInputWrapper}>
                                                <input
                                                    id="manual-to"
                                                    type="text"
                                                    value={currentManualToLocation}
                                                    onChange={(e) => {
                                                        setCurrentManualToLocation(e.target.value);
                                                        if (voiceInputError) setVoiceInputError(null);
                                                    }}
                                                    placeholder="e.g., Paris, or use mic..."
                                                    style={{...styles.textInput, flexGrow: 1}}
                                                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddDestination(); }}}
                                                />
                                                <button onClick={handleVoiceInputToggle} style={{...styles.iconButton, ...(isListening ? styles.micButtonListening : {})}} title="Use voice input">
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z"></path><path d="M19 10v2a7 7 0 0 1-14 0v-2"></path><line x1="12" y1="19" x2="12" y2="22"></line></svg>
                                                </button>
                                                <button onClick={handleAddDestination} style={styles.addButton} title="Add destination">+</button>
                                            </div>
                                            {voiceInputError && <p style={styles.voiceError}>{voiceInputError}</p>}
                                            <div style={styles.destinationTagsContainer}>
                                                {manualToLocations.map(loc => (
                                                    <div key={loc} style={styles.destinationTag}>
                                                        {loc}
                                                        <button onClick={() => handleRemoveDestination(loc)} style={styles.removeTagButton} title="Remove destination">&times;</button>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    </div>
                                )}
                                
                                {searchHistory.length > 0 && (
                                    <div style={styles.historyContainer}>
                                        <button onClick={() => setIsHistoryVisible(!isHistoryVisible)} style={styles.historyHeader}>
                                            <div style={{display: 'flex', alignItems: 'center', gap: '0.5rem'}}>
                                                <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 4v6h6"/><path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"/></svg>
                                                <span>Search History</span>
                                            </div>
                                            <span style={{ transition: 'transform 0.2s', transform: `rotate(${isHistoryVisible ? '180deg' : '0deg'})`}}>▼</span>
                                        </button>
                                        {isHistoryVisible && (
                                            <div style={styles.historyList}>
                                                {searchHistory.map(item => (
                                                    <div key={item.id} style={styles.historyItem} onClick={() => handleHistoryClick(item)}>
                                                        {item.imageUrl ? 
                                                            <img src={item.imageUrl} style={styles.historyImage} alt={item.location} />
                                                            : <div style={styles.historyIcon}><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"/><circle cx="12" cy="10" r="3"/></svg></div>
                                                        }
                                                        <span style={styles.historyLocation}>{item.location}</span>
                                                    </div>
                                                ))}
                                                <button onClick={handleClearHistory} style={styles.clearHistoryButton}>Clear History</button>
                                            </div>
                                        )}
                                    </div>
                                )}

                                <div style={styles.thinkingModeContainer}>
                                    <div>
                                        <label style={styles.thinkingModeLabel} htmlFor="thinking-mode-toggle">High-Quality Mode</label>
                                        <p style={styles.thinkingModeDescription}>For deeper analysis (uses Gemini 2.5 Pro).</p>
                                    </div>
                                    <label className="switch">
                                        <input type="checkbox" id="thinking-mode-toggle" checked={isThinkingMode} onChange={(e) => setIsThinkingMode(e.target.checked)} />
                                        <span className="slider"></span>
                                    </label>
                                </div>

                                <button onClick={initialMode === 'photo' ? handlePhotoSubmit : handleManualSubmit} disabled={isPrimaryButtonDisabled} className="btn-primary" style={styles.button}>
                                    {isLoading ? 'Analyzing...' : (initialMode === 'photo' ? 'Identify Location' : 'Start Planning')}
                                </button>
                            </main>
                        </div>
                        {error && <div style={styles.error}>{error}</div>}

                        {isLoading && (
                            <div style={styles.loaderContainer}>
                                <div style={styles.loader}></div>
                                <p style={styles.loaderText}>{loadingMessage}</p>
                            </div>
                        )}
                    </div>
                ) : (
                    <div style={styles.resultContainer}>
                        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem'}}>
                             <button onClick={() => resetState()} style={styles.backButton}>
                                <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m15 18-6-6 6-6"/></svg>
                                New Search
                            </button>
                        </div>
                       
                        {isAlertBannerVisible && travelAlerts && !travelAlerts.toLowerCase().includes('no significant travel alerts') && (
                            <div style={styles.alertBanner}>
                                <div style={styles.alertBannerIcon}>
                                    <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m21.73 18-8-14a2 2 0 0 0-3.46 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
                                </div>
                                <div style={styles.alertBannerContent}>
                                    <h4 style={styles.alertBannerTitle}>Travel Alert</h4>
                                    <div className="resultDescription toolkit-result" dangerouslySetInnerHTML={{ __html: renderMarkdown(travelAlerts) }} />
                                </div>
                                <button style={styles.alertBannerClose} onClick={() => setIsAlertBannerVisible(false)} title="Dismiss">&times;</button>
                            </div>
                        )}
                         <div className="result-grid">
                            {/* Left Column (Sticky) */}
                            <div className="left-column">
                                <div className="map-and-poi-container">
                                    <div style={styles.mapContainer}>
                                        <div style={styles.mapControlsContainer}>
                                            <div style={styles.mapViewToggle}>
                                                <button style={mapType === 'roadmap' ? styles.mapViewButtonActive : styles.mapViewButton} onClick={() => setMapType('roadmap')}>
                                                    Map
                                                </button>
                                                <button style={mapType === 'satellite' ? styles.mapViewButtonActive : styles.mapViewButton} onClick={() => setMapType('satellite')}>
                                                    Satellite
                                                </button>
                                            </div>
                                            <div style={{display: 'flex', gap: '0.5rem'}}>
                                                <button onClick={() => setMapZoom(z => Math.min(21, z + 1))} style={styles.recenterButton} title="Zoom in">
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"></line><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                                                </button>
                                                <button onClick={() => setMapZoom(z => Math.max(1, z - 1))} style={styles.recenterButton} title="Zoom out">
                                                     <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="5" y1="12" x2="19" y2="12"></line></svg>
                                                </button>
                                                <button onClick={handleRecenterMap} style={styles.recenterButton} title="Recenter map">
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 21v-2m0-14V3m9 9h-2M5 12H3m15.6-6.6-.9.9M6.3 17.7l-.9.9m13.3 0-.9-.9M6.3 6.3l-.9-.9"/></svg>
                                                </button>
                                            </div>
                                        </div>
                                        <iframe 
                                            key={`${mapQuery}-${mapType}-${mapZoom}`}
                                            style={styles.mapFrame} 
                                            loading="lazy" 
                                            allowFullScreen 
                                            src={`https://maps.google.com/maps?q=${encodeURIComponent(mapQuery)}&hl=en&z=${mapZoom}&output=embed${mapType === 'satellite' ? '&t=k' : ''}`}>
                                        </iframe>
                                        { selectedPOI && (
                                            createPortal(
                                                <div style={styles.mapPopup}>
                                                    <button onClick={() => setSelectedPOI(null)} style={styles.mapPopupCloseButton} title="Close">&times;</button>
                                                    <h4 style={styles.mapPopupTitle}>{selectedPOI.name}</h4>
                                                    <p style={styles.mapPopupDescription}>{selectedPOI.description}</p>
                                                    <button onClick={() => handleGetDirections(selectedPOI.latitude, selectedPOI.longitude)} style={styles.mapPopupDirectionsButton}>Get Directions</button>
                                                </div>,
                                                document.getElementById('popup-root')!
                                            )
                                        )}
                                    </div>
                                    <div className="exploreNearbySection">
                                        <h3 style={styles.sectionTitle}>Explore Nearby</h3>
                                        <div className="exploreNearbyGrid">
                                            {exploreCategories.map(cat => (
                                                <div key={cat.title} className="exploreCard" onClick={() => handleNearbySearch(`${cat.query} near ${result.location}`)}>
                                                    <div className="exploreCardIcon">{cat.icon}</div>
                                                    <h4 className="exploreCardTitle">{cat.title}</h4>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                    <div style={styles.poiSection}>
                                        <div style={styles.poiHeader}>
                                            <h3 style={styles.sectionTitle}>Points of Interest</h3>
                                            <div style={styles.poiFilterContainer}>
                                                <button style={poiFilter === 'all' ? styles.poiFilterButtonActive : styles.poiFilterButton} onClick={() => {setPoiFilter('all'); setSelectedPOI(null);}} title="All">
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/></svg>
                                                </button>
                                                <button style={poiFilter === 'food' ? styles.poiFilterButtonActive : styles.poiFilterButton} onClick={() => {setPoiFilter('food'); setSelectedPOI(null);}} title="Food">
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Z"/></svg>
                                                </button>
                                                <button style={poiFilter === 'sights' ? styles.poiFilterButtonActive : styles.poiFilterButton} onClick={() => {setPoiFilter('sights'); setSelectedPOI(null);}} title="Sights">
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10 7Z"/><circle cx="12" cy="12" r="3"/></svg>
                                                </button>
                                                <button style={poiFilter === 'stays' ? styles.poiFilterButtonActive : styles.poiFilterButton} onClick={() => {setPoiFilter('stays'); setSelectedPOI(null);}} title="Stays">
                                                    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 21v-2a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v2"/><circle cx="12" cy="10" r="4"/><path d="M12 2v2"/><path d="M19 5 17 7"/><path d="m5 5 2 2"/></svg>
                                                </button>
                                            </div>
                                        </div>
                                        <div style={styles.poiList}>
                                            {filteredPois.map((poi, index) => (
                                                <div 
                                                    key={poi.name}
                                                    // Fix: The ref callback should not return a value. Wrap the assignment in braces to ensure an implicit `undefined` return.
                                                    ref={el => { poiRefs.current[poi.name] = el; }}
                                                    style={{...styles.poiCard, animationDelay: `${index * 50}ms`, ...(selectedPOI?.name === poi.name && styles.poiCardSelected)}} 
                                                    onClick={() => setSelectedPOI(poi)}>
                                                    <div style={styles.poiIconContainer}>
                                                        {poi.category === 'food' ? <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2"/><path d="M7 2v20"/><path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Z"/></svg>
                                                        : poi.category === 'sights' ? <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10 7Z"/><circle cx="12" cy="12" r="3"/></svg>
                                                        : poi.category === 'stays' ? <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 21v-2a4 4 0 0 1 4-4h12a4 4 0 0 1 4 4v2"/><circle cx="12" cy="10" r="4"/><path d="M12 2v2"/><path d="M19 5 17 7"/><path d="m5 5 2 2"/></svg>
                                                        : <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                                                        }
                                                    </div>
                                                    <div style={styles.poiCardContent}>
                                                        <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start'}}>
                                                            <h4 style={styles.poiName}>{poi.name}</h4>
                                                            <button 
                                                                onClick={(e) => { e.stopPropagation(); handleSpeak(poi.description, poi.name); }} 
                                                                style={styles.speakButtonSmall} 
                                                                title={isSpeaking && speakingTextId === poi.name ? 'Stop narration' : 'Read description aloud'}>
                                                                {isSpeaking && speakingTextId === poi.name 
                                                                    ? <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="1"><rect x="6" y="6" width="12" height="12"></rect></svg>
                                                                    : <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon></svg>
                                                                }
                                                            </button>
                                                        </div>
                                                        <p style={styles.poiDescription}>{poi.description}</p>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            </div>
                            
                            {/* Right Column (Scrollable) */}
                            <div className="right-column">
                                {heroImageUrl && (
                                    <div style={styles.heroImageContainer}>
                                        <img src={heroImageUrl} alt={`A view of ${result.location}`} style={styles.heroImage} />
                                    </div>
                                )}
                                <div style={{display: 'flex', alignItems: 'center', gap: '1rem', marginBottom: '2rem'}}>
                                    <h2 style={{...styles.resultLocation, margin: 0}} className="gradient-text">{result.location}</h2>
                                     <button onClick={() => handleSpeak(result.description, result.location)} style={styles.speakButton} title={isSpeaking && speakingTextId === result.location ? 'Stop narration' : 'Read description aloud'}>
                                        {isSpeaking && speakingTextId === result.location 
                                            ? <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12"></rect></svg>
                                            : <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"></polygon><path d="M19.07 4.93a10 10 0 0 1 0 14.14M15.54 8.46a5 5 0 0 1 0 7.07"></path></svg>
                                        }
                                    </button>
                                </div>
                                <div style={styles.detailsContainer}>
                                    <div style={styles.tabsContainer}>
                                        <button style={activeTab === 'about' ? styles.tabButtonActive : styles.tabButton} onClick={() => setActiveTab('about')}>About</button>
                                        <button style={activeTab === 'events' ? styles.tabButtonActive : styles.tabButton} onClick={() => setActiveTab('events')}>Events</button>
                                        <button style={activeTab === 'know' ? styles.tabButtonActive : styles.tabButton} onClick={() => setActiveTab('know')}>Know Before You Go</button>
                                        <button style={activeTab === 'toolkit' ? styles.tabButtonActive : styles.tabButton} onClick={() => setActiveTab('toolkit')}>Toolkit</button>
                                        <button style={activeTab === 'sources' ? styles.tabButtonActive : styles.tabButton} onClick={() => setActiveTab('sources')}>Sources</button>
                                    </div>
                                    <div style={styles.tabContent}>
                                        {activeTab === 'about' && (
                                            <div style={{animation: 'fadeIn 0.5s'}}>
                                                <div style={styles.detailsCard}>
                                                    <div className="resultDescription" dangerouslySetInnerHTML={{ __html: renderMarkdown(result.description) }} />
                                                </div>
                                                
                                                {/* Follow-up Chat */}
                                                <div style={{...styles.detailsCard, marginTop: '2rem'}}>
                                                    <h3 style={styles.sectionTitle}>Ask a Follow-up Question</h3>
                                                    <div style={styles.chatContainer} ref={chatContainerRef}>
                                                        {chatHistory.map((msg, index) => (
                                                            <div key={index} style={msg.role === 'user' ? styles.chatMessageUser : styles.chatMessageModel}>
                                                                <div dangerouslySetInnerHTML={{ __html: renderMarkdown(msg.text) }} />
                                                            </div>
                                                        ))}
                                                        {isChatLoading && (
                                                             <div style={styles.chatMessageModel}><div style={styles.loaderSmall}></div></div>
                                                        )}
                                                    </div>
                                                    <form onSubmit={handleFollowUpSubmit} style={styles.chatInputForm}>
                                                        <input 
                                                            type="text"
                                                            value={currentChatMessage}
                                                            onChange={(e) => setCurrentChatMessage(e.target.value)}
                                                            placeholder={`Ask about ${result.location}...`}
                                                            style={styles.chatInput}
                                                            disabled={isChatLoading}
                                                        />
                                                        <button type="submit" style={styles.chatSubmitButton} disabled={isChatLoading || !currentChatMessage.trim()} title="Send">
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" y1="2" x2="11" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>
                                                        </button>
                                                    </form>
                                                </div>

                                                <div style={{...styles.detailsCard, ...styles.feedbackContainer, marginTop: '2rem'}}>
                                                    <h4 style={styles.feedbackTitle}>Was this information helpful?</h4>
                                                    <div style={styles.feedbackButtons}>
                                                        <button style={styles.feedbackButton} onClick={() => handleShare('location')} aria-label="Share location" title="Share location" >
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" x2="12" y1="2" y2="15"/></svg>
                                                        </button>
                                                        {shareConfirmation && <div style={styles.shareConfirmation}>{shareConfirmation}</div>}
                                                        <button style={{...styles.feedbackButton, ...(locationRating === 'up' && styles.feedbackButtonActive)}} onClick={() => handleRating('location', 'up')} aria-label="Thumbs up" title="Helpful">
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 10v12"/><path d="M17 10V4a2 2 0 0 0-2-2h-1a2 2 0 0 0-2 2v6h-1a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h9.4a2 2 0 0 0 1.9-2.4l-1-6A2 2 0 0 0 17 10Z"/></svg>
                                                        </button>
                                                        <button style={{...styles.feedbackButton, ...(locationRating === 'down' && styles.feedbackButtonActive)}} onClick={() => handleRating('location', 'down')} aria-label="Thumbs down" title="Not helpful">
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 14V2"/><path d="M17 14v6a2 2 0 0 0 2 2h-1a2 2 0 0 0-2-2v-6h-1a2 2 0 0 0-2-2V4a2 2 0 0 0-2-2H8.6a2 2 0 0 0-1.9 2.4l1 6A2 2 0 0 0 9 14h8Z"/></svg>
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        )}

                                        {activeTab === 'events' && (
                                            <div style={{animation: 'fadeIn 0.5s'}}>
                                                {isLoadingEvents ? (
                                                    <div style={{display: 'flex', justifyContent: 'center', padding: '2rem'}}><div style={styles.loaderSmall}></div></div>
                                                ) : localEvents && localEvents.length > 0 ? (
                                                    <div className="eventsContainer">
                                                        {localEvents.map((event, index) => (
                                                            <div key={index} className="eventCard">
                                                                <div className="eventCardHeader">
                                                                    <h4 className="eventCardTitle">{event.name}</h4>
                                                                    {event.date && <p className="eventCardDate">{event.date}</p>}
                                                                </div>
                                                                <p className="eventCardDescription">{event.description}</p>
                                                                {event.link && (
                                                                    <a href={event.link} target="_blank" rel="noopener noreferrer" className="eventCardLink">
                                                                        Learn More
                                                                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M7 17l9.2-9.2M17 17V7H7"/></svg>
                                                                    </a>
                                                                )}
                                                            </div>
                                                        ))}
                                                    </div>
                                                ) : (
                                                    <div style={styles.detailsCard}>
                                                        <p>No upcoming events found for this location at the moment.</p>
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {activeTab === 'know' && (
                                            <div style={{animation: 'fadeIn 0.5s'}}>
                                                <div style={styles.detailsCard}>
                                                    <h3 style={styles.sectionTitle}>Things to Know Before You Go</h3>
                                                    <div className="resultDescription" dangerouslySetInnerHTML={{ __html: renderMarkdown(result.thingsToKnow) }} />
                                                </div>
                                                <div style={{...styles.detailsCard, marginTop: '2rem'}}>
                                                    <div style={styles.accordionHeader} onClick={handleManualFetchTravelAlerts}>
                                                        <h3 style={{...styles.sectionTitle, margin: 0}}>Check for Travel Alerts</h3>
                                                        {isLoadingAlerts ? <div style={styles.loaderSmall}></div> : <span style={{fontSize: '1.5rem'}}>+</span>}
                                                    </div>
                                                     {travelAlerts && (
                                                         <div style={{...styles.accordionContent, display: 'block'}}>
                                                            <div className="resultDescription" dangerouslySetInnerHTML={{ __html: renderMarkdown(travelAlerts) }} />
                                                        </div>
                                                    )}
                                                </div>
                                            </div>
                                        )}
                                        
                                        {activeTab === 'toolkit' && (
                                            <div style={{animation: 'fadeIn 0.5s'}}>
                                                {isLoadingToolkitData ? (
                                                    <div style={{ display: 'flex', justifyContent: 'center', padding: '2rem' }}><div style={styles.loader}></div></div>
                                                ) : toolkitError ? (
                                                    <div style={styles.error}>{toolkitError}</div>
                                                ) : toolkitData ? (
                                                    <>
                                                        <div style={styles.toolkitGrid}>
                                                            <div style={styles.toolkitCard}>
                                                                <h4 style={styles.toolkitCardTitle}>Currency Converter</h4>
                                                                <div style={styles.toolkitCardContent}>
                                                                    <input type="number" value={currencyAmount} onChange={e => setCurrencyAmount(e.target.value)} style={styles.textInput} />
                                                                    <select value={currencyFrom} onChange={e => setCurrencyFrom(e.target.value)} style={styles.textInput}>
                                                                        {commonCurrencies.map(c => <option key={c} value={c}>{c}</option>)}
                                                                    </select>
                                                                    <span>to</span>
                                                                    <select value={currencyTo} onChange={e => setCurrencyTo(e.target.value)} style={styles.textInput}>
                                                                        {commonCurrencies.map(c => <option key={c} value={c}>{c}</option>)}
                                                                    </select>
                                                                </div>
                                                                <button onClick={handleCurrencyConversion} style={styles.toolkitCardButton} disabled={isLoadingCurrency}>{isLoadingCurrency ? '...' : 'Convert'}</button>
                                                                {currencyResult && <p style={styles.toolkitResultText}>{currencyResult}</p>}
                                                            </div>
                                                             <div style={styles.toolkitCard}>
                                                                <h4 style={styles.toolkitCardTitle}>Budget Estimator</h4>
                                                                <div style={styles.toolkitCardContent}>
                                                                    <select value={budgetPeople} onChange={e => setBudgetPeople(e.target.value)} style={styles.textInput}>
                                                                        <option value="1">1 Person</option><option value="2">2 People</option><option value="4">4 People</option>
                                                                    </select>
                                                                    <select value={budgetStyle} onChange={e => setBudgetStyle(e.target.value)} style={styles.textInput}>
                                                                        <option>Budget</option><option>Mid-Range</option><option>Luxury</option>
                                                                    </select>
                                                                </div>
                                                                <button onClick={handleEstimateBudget} style={styles.toolkitCardButton} disabled={isLoadingBudget}>{isLoadingBudget ? '...' : 'Estimate'}</button>
                                                                {budgetResult && <div className="resultDescription toolkit-result" dangerouslySetInnerHTML={{ __html: renderMarkdown(budgetResult) }} />}
                                                            </div>
                                                        </div>

                                                        <div style={{...styles.detailsCard, marginTop: '2rem'}}>
                                                            <h4 style={styles.toolkitCardTitle}>Translator</h4>
                                                            <textarea
                                                                value={translateText}
                                                                onChange={(e) => setTranslateText(e.target.value)}
                                                                placeholder="Enter text to translate..."
                                                                style={{...styles.textInput, width: '100%', minHeight: '80px', resize: 'vertical'}}
                                                            />
                                                            <div style={{display: 'flex', gap: '1rem', alignItems: 'center', marginTop: '1rem'}}>
                                                                <span>Translate to:</span>
                                                                <select value={translateToLang} onChange={e => setTranslateToLang(e.target.value)} style={styles.textInput}>
                                                                    {commonLanguages.map(lang => <option key={lang} value={lang}>{lang}</option>)}
                                                                </select>
                                                                <button onClick={handleTranslate} style={styles.toolkitCardButton} disabled={isTranslating}>{isTranslating ? '...' : 'Translate'}</button>
                                                            </div>
                                                            {translationResult && <p style={styles.toolkitResultText}>{translationResult}</p>}
                                                        </div>

                                                        {toolkitItems.map(item => (
                                                            <div key={item.key} style={{...styles.detailsCard, marginTop: '1rem'}}>
                                                                <div style={styles.accordionHeader} onClick={() => setActiveAccordion(activeAccordion === item.key ? null : item.key)}>
                                                                    <div style={{display: 'flex', alignItems: 'center', gap: '0.75rem'}}>
                                                                        {item.icon}
                                                                        <h3 style={{...styles.sectionTitle, margin: 0, fontSize: '1rem'}}>{item.title}</h3>
                                                                    </div>
                                                                    <span style={{ transition: 'transform 0.2s', transform: `rotate(${activeAccordion === item.key ? '45deg' : '0deg'})`}}>+</span>
                                                                </div>
                                                                <div style={{...styles.accordionContent, display: activeAccordion === item.key ? 'block' : 'none'}}>
                                                                    <div className="resultDescription toolkit-result" dangerouslySetInnerHTML={{ __html: renderMarkdown((toolkitData as any)?.[item.key] || 'Not available.') }} />
                                                                </div>
                                                            </div>
                                                        ))}
                                                    </>
                                                ) : null}
                                            </div>
                                        )}
                                        
                                        {activeTab === 'sources' && (
                                            <div style={{animation: 'fadeIn 0.5s'}}>
                                                <div style={styles.detailsCard}>
                                                    <h3 style={styles.sectionTitle}>Sources</h3>
                                                    <div style={styles.sourceList}>
                                                        {result.sources.length > 0 ? result.sources.map((source, index) => (
                                                            <div key={index} style={styles.sourceItem}>
                                                                <a href={source.web?.uri || source.maps?.uri} target="_blank" rel="noopener noreferrer" style={styles.sourceLink}>
                                                                    <span style={styles.sourceTitle}>{source.web?.title || source.maps?.title || "Source"}</span>
                                                                    <span style={styles.sourceUri}>{source.web?.uri || source.maps?.uri}</span>
                                                                </a>
                                                            </div>
                                                        )) : <p>No sources found.</p>}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                </div>

                                <div style={{...styles.card, marginTop: '2.5rem', animation: 'fadeInUp 0.6s 0.2s ease-out both'}}>
                                    <button onClick={() => setIsTripPlannerVisible(!isTripPlannerVisible)} style={styles.tripPlannerToggle}>
                                        <div style={{display: 'flex', alignItems: 'center', gap: '0.5rem'}}>
                                            <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/></svg>
                                            <h3 style={{...styles.sectionTitle, margin: 0}}>Create a Trip Itinerary</h3>
                                        </div>
                                        <span style={{ transition: 'transform 0.2s', transform: `rotate(${isTripPlannerVisible ? '180deg' : '0deg'})`}}>▼</span>
                                    </button>
                                    {isTripPlannerVisible && (
                                        <div style={styles.tripPlannerContainer}>
                                            <div style={styles.tripPlannerForm}>
                                                <div style={styles.formRow}>
                                                    <div style={styles.formGroup}>
                                                        <label htmlFor="trip-days" style={styles.inputLabel}>Duration (Days)</label>
                                                        <input id="trip-days" type="number" min="1" max="14" value={tripDays} onChange={(e) => setTripDays(Number(e.target.value))} style={styles.textInput} />
                                                    </div>
                                                    <div style={styles.formGroup}>
                                                        <label htmlFor="trip-from" style={styles.inputLabel}>Starting From</label>
                                                        <input id="trip-from" type="text" value={tripFromLocation} onChange={(e) => setTripFromLocation(e.target.value)} placeholder="e.g., London" style={styles.textInput} />
                                                    </div>
                                                    <div style={styles.formGroup}>
                                                        <label htmlFor="trip-theme" style={styles.inputLabel}>Travel Style</label>
                                                        <select id="trip-theme" value={tripTheme} onChange={(e) => setTripTheme(e.target.value as any)} style={styles.textInput}>
                                                            <option>Default</option><option>Adventure</option><option>Relaxation</option><option>Cultural</option>
                                                        </select>
                                                    </div>
                                                </div>
                                                <button onClick={handleGenerateItinerary} disabled={isPlanningTrip} style={{...styles.button, width: '100%'}}>
                                                    {isPlanningTrip ? 'Generating Itinerary...' : 'Generate Itinerary'}
                                                </button>
                                            </div>
                                            {isPlanningTrip && <div style={{display: 'flex', justifyContent: 'center', padding: '2rem'}}><div style={styles.loader}></div></div>}
                                            {planTripError && <div style={styles.error}>{planTripError}</div>}
                                            {itinerary && (
                                                <div style={styles.itineraryContainer}>
                                                    <div style={styles.itineraryHeader}>
                                                        <h3 style={{...styles.sectionTitle, margin: 0, fontSize: '1.5rem'}}>Your Custom Itinerary</h3>
                                                        <button onClick={() => handleShare('itinerary')} style={styles.shareButton}>
                                                            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><polyline points="16 6 12 2 8 6"/><line x1="12" x2="12" y1="2" y2="15"/></svg>
                                                            <span>Share Itinerary</span>
                                                        </button>
                                                    </div>
                                                    <div className="resultDescription" dangerouslySetInnerHTML={{ __html: renderMarkdown(itinerary.plan) }} />
                                                    {itinerary.sources.length > 0 && (
                                                        <div style={{marginTop: '2rem'}}>
                                                            <h4 style={{...styles.sectionTitle, fontSize: '1.1rem'}}>Itinerary Sources</h4>
                                                            <div style={styles.sourceList}>
                                                                {itinerary.sources.map((source, index) => (
                                                                    <div key={index} style={styles.sourceItem}>
                                                                        <a href={source.web?.uri || source.maps?.uri} target="_blank" rel="noopener noreferrer" style={styles.sourceLink}>
                                                                            <span style={styles.sourceTitle}>{source.web?.title || source.maps?.title || "Source"}</span>
                                                                        </a>
                                                                    </div>
                                                                ))}
                                                            </div>
                                                        </div>
                                                    )}
                                                     <div style={{...styles.feedbackContainer, marginTop: '2rem'}}>
                                                        <h4 style={styles.feedbackTitle}>Was this itinerary helpful?</h4>
                                                        <div style={styles.feedbackButtons}>
                                                            <button style={{...styles.feedbackButton, ...(tripRating === 'up' && styles.feedbackButtonActive)}} onClick={() => handleRating('trip', 'up')} aria-label="Thumbs up" title="Helpful"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 10v12"/><path d="M17 10V4a2 2 0 0 0-2-2h-1a2 2 0 0 0-2 2v6h-1a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h9.4a2 2 0 0 0 1.9-2.4l-1-6A2 2 0 0 0 17 10Z"/></svg></button>
                                                            <button style={{...styles.feedbackButton, ...(tripRating === 'down' && styles.feedbackButtonActive)}} onClick={() => handleRating('trip', 'down')} aria-label="Thumbs down" title="Not helpful"><svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M7 14V2"/><path d="M17 14v6a2 2 0 0 0 2 2h-1a2 2 0 0 0-2-2v-6h-1a2 2 0 0 0-2-2V4a2 2 0 0 0-2-2H8.6a2 2 0 0 0-1.9 2.4l1 6A2 2 0 0 0 9 14h8Z"/></svg></button>
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};

const styles: { [key: string]: React.CSSProperties } = {
    appWrapper: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        minHeight: '100vh',
        padding: '2rem 1rem',
        boxSizing: 'border-box',
    },
    homeContainer: {
        width: '100%',
        maxWidth: '1200px',
        margin: 'auto',
        display: 'grid',
        gridTemplateColumns: '1fr',
        alignItems: 'center',
        gap: '3rem',
        padding: '2rem 0',
    },
    heroSection: {
        textAlign: 'center',
    },
    logo: { width: '48px', height: '48px' },
    appName: { fontSize: '3.5rem', fontWeight: 800, margin: 0, letterSpacing: '-0.04em' },
    heroSubtitle: {
        fontSize: '1.25rem',
        color: 'var(--text-secondary)',
        margin: '0.5rem 0 1.5rem 0',
        fontWeight: 400,
    },
    heroDescription: {
        fontSize: '1rem',
        color: 'var(--text-secondary)',
        maxWidth: '600px',
        margin: '0 auto',
        lineHeight: 1.6,
    },
    contentWrapper: {
        width: '100%',
        maxWidth: '1200px',
        display: 'flex',
        flexDirection: 'column',
        gap: '2rem',
    },
    card: {
        backgroundColor: 'var(--color-surface)',
        borderRadius: 'var(--border-radius)',
        border: '1px solid var(--border-color)',
        padding: '2rem',
        boxShadow: 'var(--shadow-lg)',
    },
    initialModeSelector: {
        display: 'flex',
        backgroundColor: 'var(--color-background)',
        borderRadius: '12px',
        padding: '4px',
        marginBottom: '1.5rem',
    },
    initialModeButton: {
        flex: 1,
        padding: '0.75rem 1rem',
        border: 'none',
        backgroundColor: 'transparent',
        color: 'var(--text-secondary)',
        borderRadius: '8px',
        cursor: 'pointer',
        transition: 'all 0.2s ease-in-out',
        fontWeight: 500,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.5rem',
    },
    initialModeButtonActive: {
        flex: 1,
        padding: '0.75rem 1rem',
        border: 'none',
        backgroundColor: 'var(--color-surface)',
        color: 'var(--color-primary)',
        borderRadius: '8px',
        cursor: 'pointer',
        transition: 'all 0.2s ease-in-out',
        fontWeight: 600,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '0.5rem',
        boxShadow: 'var(--shadow-sm)',
    },
    uploadArea: {
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
        width: '100%',
        minHeight: '200px',
        border: '2px dashed var(--border-color)',
        borderRadius: 'var(--border-radius)',
        cursor: 'pointer',
        transition: 'border-color 0.2s, background-color 0.2s',
        backgroundColor: 'var(--color-background)',
        overflow: 'hidden',
    },
    previewImage: {
        width: '100%',
        height: '100%',
        objectFit: 'contain',
        maxHeight: '400px'
    },
    uploadPlaceholder: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '1rem',
        color: 'var(--text-secondary)',
        textAlign: 'center',
    },
    uploadText: {
        fontSize: '1.1rem',
        lineHeight: 1.5,
    },
    manualInputContainer: {
        display: 'flex',
        flexDirection: 'column',
        gap: '1.5rem',
    },
    inputGroup: { display: 'flex', flexDirection: 'column', gap: '0.5rem' },
    inputLabel: {
        fontSize: '0.9rem',
        fontWeight: 500,
        color: 'var(--text-secondary)',
        marginLeft: '0.25rem'
    },
    textInput: {
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-primary)',
        borderRadius: '10px',
        padding: '0.75rem 1rem',
        fontSize: '1rem',
        width: '100%',
        boxSizing: 'border-box',
        transition: 'border-color 0.2s, box-shadow 0.2s'
    },
    destinationInputWrapper: {
        display: 'flex',
        gap: '0.5rem',
        alignItems: 'center'
    },
    iconButton: {
        background: 'var(--color-surface)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-secondary)',
        padding: '0.5rem',
        borderRadius: '10px',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '46px',
        width: '46px',
        transition: 'all 0.2s ease'
    },
    micButtonListening: {
        backgroundColor: 'var(--color-danger)',
        color: '#FFFFFF',
        animation: 'pulse 2s infinite',
    },
    addButton: {
        backgroundColor: 'var(--color-primary)',
        color: 'white',
        border: 'none',
        borderRadius: '10px',
        width: '46px',
        height: '46px',
        fontSize: '1.5rem',
        fontWeight: 500,
        cursor: 'pointer',
        transition: 'background-color 0.2s'
    },
    destinationTagsContainer: {
        display: 'flex',
        flexWrap: 'wrap',
        gap: '0.5rem',
        marginTop: '0.5rem',
        padding: '0 0.25rem'
    },
    destinationTag: {
        backgroundColor: 'var(--color-background)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-secondary)',
        padding: '0.25rem 0.75rem',
        borderRadius: '16px',
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        fontSize: '0.9rem'
    },
    removeTagButton: {
        background: 'none',
        border: 'none',
        color: 'var(--text-tertiary)',
        cursor: 'pointer',
        fontSize: '1.2rem',
        lineHeight: 1,
        padding: '0 0 2px 0'
    },
    voiceError: {
        color: 'var(--color-danger)',
        fontSize: '0.8rem',
        margin: '0.5rem 0 0 0.25rem'
    },
    historyContainer: {
        marginTop: '1.5rem',
        borderTop: '1px solid var(--border-color)',
        paddingTop: '1.5rem',
    },
    historyHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        width: '100%',
        background: 'none',
        border: 'none',
        color: 'var(--text-secondary)',
        padding: '0',
        cursor: 'pointer',
        fontSize: '1rem',
        fontWeight: 500
    },
    historyList: {
        marginTop: '1rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem',
        animation: 'fadeIn 0.3s ease-in-out'
    },
    historyItem: {
        display: 'flex',
        alignItems: 'center',
        gap: '1rem',
        padding: '0.75rem',
        backgroundColor: 'var(--color-background)',
        borderRadius: '8px',
        cursor: 'pointer',
        transition: 'background-color 0.2s'
    },
    historyImage: {
        width: '40px',
        height: '40px',
        borderRadius: '6px',
        objectFit: 'cover'
    },
    historyIcon: {
        width: '40px',
        height: '40px',
        borderRadius: '6px',
        backgroundColor: '#E9ECEF',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        color: 'var(--text-secondary)'
    },
    historyLocation: { color: 'var(--text-primary)', fontWeight: 500 },
    clearHistoryButton: {
        alignSelf: 'flex-end',
        background: 'none',
        border: 'none',
        color: 'var(--text-secondary)',
        fontSize: '0.8rem',
        cursor: 'pointer',
        textDecoration: 'underline'
    },
    thinkingModeContainer: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '1rem',
        backgroundColor: 'var(--color-background)',
        borderRadius: '12px',
        marginTop: '1.5rem'
    },
    thinkingModeLabel: { fontWeight: 500, color: 'var(--text-primary)' },
    thinkingModeDescription: { fontSize: '0.8rem', color: 'var(--text-secondary)', margin: '0.25rem 0 0 0' },
    button: {
        width: '100%',
        padding: '1rem',
        fontSize: '1rem',
        fontWeight: 'bold',
        color: '#FFFFFF',
        border: 'none',
        borderRadius: '12px',
        cursor: 'pointer',
        marginTop: '1.5rem'
    },
    error: {
        color: 'var(--color-danger)',
        backgroundColor: '#F8D7DA',
        border: '1px solid #F5C6CB',
        borderRadius: '8px',
        padding: '1rem',
        marginTop: '1.5rem',
        textAlign: 'center'
    },
    loaderContainer: {
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: '1rem',
        margin: '2rem 0'
    },
    loader: {
        border: '4px solid #DEE2E6',
        borderTop: '4px solid var(--color-primary)',
        borderRadius: '50%',
        width: '40px',
        height: '40px',
        animation: 'spin 1s linear infinite'
    },
    loaderSmall: {
        border: '3px solid #DEE2E6',
        borderTop: '3px solid var(--color-primary-light)',
        borderRadius: '50%',
        width: '24px',
        height: '24px',
        animation: 'spin 1s linear infinite'
    },
    loaderText: { color: 'var(--text-secondary)' },
    resultContainer: {
        width: '100%',
        animation: 'fadeInUp 0.6s 0.2s ease-out both',
    },
    backButton: {
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem',
        background: 'none',
        border: 'none',
        color: 'var(--text-secondary)',
        fontWeight: 500,
        cursor: 'pointer',
        padding: '0.5rem 0'
    },
    alertBanner: {
        display: 'flex',
        alignItems: 'flex-start',
        gap: '1rem',
        backgroundColor: '#FFF3CD',
        border: '1px solid #FFEEBA',
        borderRadius: 'var(--border-radius)',
        padding: '1rem 1.5rem',
        marginBottom: '2rem',
        animation: 'fadeInUp 0.5s ease-out both',
        color: '#856404',
    },
    alertBannerIcon: {
        flexShrink: 0,
        marginTop: '0.25rem',
    },
    alertBannerContent: {
        flexGrow: 1,
    },
    alertBannerTitle: {
        margin: '0 0 0.5rem 0',
        color: '#856404',
        fontSize: '1.1rem',
    },
    alertBannerClose: {
        background: 'none',
        border: 'none',
        color: '#856404',
        fontSize: '1.75rem',
        cursor: 'pointer',
        padding: '0',
        lineHeight: 1,
        opacity: 0.7,
    },
    heroImageContainer: {
        width: '100%',
        height: '350px',
        borderRadius: 'var(--border-radius)',
        overflow: 'hidden',
        marginBottom: '2rem',
        backgroundColor: 'var(--color-background)',
        border: '1px solid var(--border-color)',
    },
    heroImage: {
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        animation: 'fadeIn 0.5s',
    },
    mapControlsContainer: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        padding: '0.5rem',
        position: 'absolute',
        top: '10px',
        left: '10px',
        right: '10px',
        zIndex: 10,
    },
    mapViewToggle: {
        display: 'flex',
        backgroundColor: 'rgba(255,255,255,0.8)',
        backdropFilter: 'blur(5px)',
        borderRadius: '8px',
        padding: '4px',
        boxShadow: 'var(--shadow-md)',
    },
    mapViewButton: {
        padding: '0.5rem 1rem',
        border: 'none',
        backgroundColor: 'transparent',
        color: 'var(--text-secondary)',
        borderRadius: '6px',
        cursor: 'pointer',
        fontWeight: 500,
        transition: 'all 0.2s'
    },
    mapViewButtonActive: {
        padding: '0.5rem 1rem',
        border: 'none',
        backgroundColor: 'var(--color-primary)',
        color: '#FFFFFF',
        borderRadius: '6px',
        cursor: 'pointer',
        fontWeight: 500,
        boxShadow: 'var(--shadow-sm)'
    },
    recenterButton: {
        background: 'rgba(255,255,255,0.8)',
        backdropFilter: 'blur(5px)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-secondary)',
        width: '40px',
        height: '40px',
        borderRadius: '8px',
        cursor: 'pointer',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        transition: 'all 0.2s ease',
        boxShadow: 'var(--shadow-md)',
    },
    mapContainer: {
        position: 'relative',
        width: '100%',
        height: '350px',
        borderRadius: 'var(--border-radius)',
        overflow: 'hidden',
        border: '1px solid var(--border-color)',
        backgroundColor: '#DEE2E6'
    },
    mapFrame: { border: 0, width: '100%', height: '100%' },
    mapPopup: {
        position: 'absolute',
        top: '10px',
        left: '10px',
        right: '10px',
        maxWidth: 'calc(100% - 20px)',
        backgroundColor: 'var(--color-surface)',
        borderRadius: '8px',
        border: '1px solid var(--border-color)',
        padding: '1rem',
        boxShadow: 'var(--shadow-lg)',
        animation: 'fadeInUp 0.3s ease-out both',
        zIndex: 1000
    },
    mapPopupCloseButton: {
        position: 'absolute',
        top: '8px',
        right: '8px',
        background: 'none',
        border: 'none',
        color: 'var(--text-tertiary)',
        fontSize: '1.5rem',
        cursor: 'pointer',
        lineHeight: 1
    },
    mapPopupTitle: { margin: '0 0 0.5rem 0', fontSize: '1.1rem', color: 'var(--text-primary)' },
    mapPopupDescription: { margin: '0 0 1rem 0', fontSize: '0.9rem', color: 'var(--text-secondary)' },
    mapPopupDirectionsButton: {
        width: '100%',
        padding: '0.75rem',
        fontSize: '0.9rem',
        fontWeight: 'bold',
        color: '#FFFFFF',
        backgroundColor: 'var(--color-primary)',
        border: 'none',
        borderRadius: '8px',
        cursor: 'pointer',
        transition: 'background-color 0.2s'
    },
    poiSection: {
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
    },
    poiHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    sectionTitle: {
        fontSize: '1.25rem',
        fontWeight: 600,
        color: 'var(--text-primary)',
    },
    poiFilterContainer: {
        display: 'flex',
        gap: '0.5rem',
        backgroundColor: 'var(--color-background)',
        borderRadius: '8px',
        padding: '4px',
    },
    poiFilterButton: {
        background: 'transparent',
        border: 'none',
        padding: '0.5rem',
        borderRadius: '6px',
        cursor: 'pointer',
        color: 'var(--text-secondary)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
    },
    poiFilterButtonActive: {
        background: 'var(--color-surface)',
        border: 'none',
        padding: '0.5rem',
        borderRadius: '6px',
        cursor: 'pointer',
        color: 'var(--color-primary)',
        boxShadow: 'var(--shadow-sm)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center'
    },
    poiList: {
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
        maxHeight: 'calc(100vh - 550px)',
        overflowY: 'auto',
        paddingRight: '8px'
    },
    poiCard: {
        display: 'flex',
        gap: '1rem',
        alignItems: 'center',
        backgroundColor: 'var(--color-surface)',
        borderRadius: '12px',
        padding: '1rem',
        cursor: 'pointer',
        transition: 'transform 0.2s, box-shadow 0.2s, border-color 0.2s',
        border: '1px solid var(--border-color)',
        animation: 'fadeInUp 0.4s ease-out both',
    },
    poiCardSelected: {
        borderColor: 'var(--color-primary)',
        boxShadow: '0 0 0 2px var(--color-primary-light)',
    },
    poiIconContainer: {
        width: '80px',
        height: '80px',
        borderRadius: '8px',
        backgroundColor: 'var(--color-background)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        color: 'var(--color-primary)',
    },
    poiCardContent: {
        display: 'flex',
        flexDirection: 'column',
        gap: '0.25rem',
        flexGrow: 1
    },
    poiName: {
        margin: 0,
        fontSize: '1rem',
        fontWeight: 600,
        color: 'var(--text-primary)'
    },
    poiDescription: {
        margin: 0,
        fontSize: '0.9rem',
        color: 'var(--text-secondary)',
        lineHeight: 1.5,
        flexGrow: 1,
    },
    speakButton: {
        background: 'none',
        border: 'none',
        color: 'var(--text-secondary)',
        cursor: 'pointer',
        padding: '0.5rem',
        borderRadius: '50%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
    },
    speakButtonSmall: {
        background: 'none',
        border: 'none',
        color: 'var(--text-tertiary)',
        cursor: 'pointer',
        padding: '0.25rem',
    },
    resultLocation: {
        fontSize: '2.5rem',
        fontWeight: 700,
    },
    detailsContainer: {
        marginTop: '0'
    },
    tabsContainer: {
        display: 'flex',
        borderBottom: '1px solid var(--border-color)',
        marginBottom: '2rem',
        overflowX: 'auto',
    },
    tabButton: {
        padding: '1rem 1.5rem',
        background: 'none',
        border: 'none',
        borderBottom: '2px solid transparent',
        color: 'var(--text-secondary)',
        cursor: 'pointer',
        fontWeight: 500,
        transition: 'all 0.2s',
        whiteSpace: 'nowrap',
    },
    tabButtonActive: {
        padding: '1rem 1.5rem',
        background: 'none',
        border: 'none',
        borderBottom: '2px solid var(--color-primary)',
        color: 'var(--color-primary)',
        cursor: 'pointer',
        fontWeight: 600,
        whiteSpace: 'nowrap',
    },
    tabContent: {},
    detailsCard: {
        backgroundColor: 'var(--color-surface)',
        borderRadius: '12px',
        padding: '1.5rem',
        border: '1px solid var(--border-color)',
    },
    chatContainer: {
        maxHeight: '300px',
        overflowY: 'auto',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem',
        padding: '1rem',
        backgroundColor: 'var(--color-background)',
        borderRadius: '8px',
        marginBottom: '1rem'
    },
    chatMessageUser: {
        alignSelf: 'flex-end',
        backgroundColor: 'var(--color-primary)',
        color: '#FFFFFF',
        padding: '0.75rem 1rem',
        borderRadius: '16px 16px 4px 16px',
        maxWidth: '80%'
    },
    chatMessageModel: {
        alignSelf: 'flex-start',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-primary)',
        padding: '0.75rem 1rem',
        borderRadius: '16px 16px 16px 4px',
        maxWidth: '80%'
    },
    chatInputForm: {
        display: 'flex',
        gap: '0.5rem'
    },
    chatInput: {
        flexGrow: 1,
        backgroundColor: 'var(--color-background)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-primary)',
        borderRadius: '8px',
        padding: '0.75rem 1rem',
    },
    chatSubmitButton: {
        backgroundColor: 'var(--color-primary)',
        border: 'none',
        color: '#FFFFFF',
        borderRadius: '8px',
        padding: '0.75rem',
        cursor: 'pointer'
    },
    feedbackContainer: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    feedbackTitle: {
        margin: 0,
        fontSize: '1rem',
        fontWeight: 500,
        color: 'var(--text-secondary)'
    },
    feedbackButtons: {
        display: 'flex',
        alignItems: 'center',
        gap: '0.5rem'
    },
    feedbackButton: {
        background: 'var(--color-background)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-secondary)',
        padding: '0.5rem',
        borderRadius: '8px',
        cursor: 'pointer',
        display: 'flex'
    },
    feedbackButtonActive: {
        backgroundColor: 'var(--color-primary-light)',
        borderColor: 'var(--color-primary)',
        color: 'var(--color-primary)'
    },
    shareConfirmation: {
        position: 'absolute',
        bottom: 'calc(100% + 10px)',
        left: '50%',
        transform: 'translateX(-50%)',
        backgroundColor: '#343A40',
        color: '#FFFFFF',
        padding: '0.5rem 1rem',
        borderRadius: '6px',
        fontSize: '0.8rem',
        whiteSpace: 'nowrap',
        animation: 'fadeInUp 0.3s'
    },
    accordionHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        cursor: 'pointer',
    },
    accordionContent: {
        paddingTop: '1rem',
        borderTop: '1px solid var(--border-color)',
        marginTop: '1rem'
    },
    toolkitGrid: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
        gap: '1rem',
    },
    toolkitCard: {
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--border-color)',
        borderRadius: '12px',
        padding: '1.5rem',
        display: 'flex',
        flexDirection: 'column',
        gap: '1rem'
    },
    toolkitCardTitle: { margin: 0, fontSize: '1.1rem', fontWeight: 600 },
    toolkitCardContent: {
        display: 'flex',
        gap: '0.75rem',
        alignItems: 'center',
        flexWrap: 'wrap'
    },
    toolkitCardButton: {
        padding: '0.5rem 1rem',
        backgroundColor: 'var(--color-primary-light)',
        color: 'var(--color-primary)',
        border: 'none',
        borderRadius: '8px',
        cursor: 'pointer',
        fontWeight: 500,
        alignSelf: 'flex-start'
    },
    toolkitResultText: {
        marginTop: '0.5rem',
        fontWeight: 500,
        backgroundColor: 'var(--color-background)',
        padding: '0.75rem',
        borderRadius: '8px',
    },
    sourceList: {
        display: 'flex',
        flexDirection: 'column',
        gap: '0.75rem'
    },
    sourceItem: {
        backgroundColor: 'var(--color-background)',
        padding: '0.75rem 1rem',
        borderRadius: '8px'
    },
    sourceLink: { textDecoration: 'none', color: 'inherit' },
    sourceTitle: {
        display: 'block',
        color: 'var(--text-primary)',
        fontWeight: 500,
        marginBottom: '0.25rem'
    },
    sourceUri: {
        fontSize: '0.8rem',
        color: 'var(--text-secondary)',
        wordBreak: 'break-all'
    },
    tripPlannerToggle: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        width: '100%',
        background: 'none',
        border: 'none',
        padding: 0,
        cursor: 'pointer'
    },
    tripPlannerContainer: {
        paddingTop: '2rem',
        marginTop: '2rem',
        borderTop: '1px solid var(--border-color)',
        animation: 'fadeIn 0.5s'
    },
    tripPlannerForm: {},
    formRow: {
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
        gap: '1.5rem',
        marginBottom: '2rem'
    },
    formGroup: {
        display: 'flex',
        flexDirection: 'column',
        gap: '0.5rem'
    },
    itineraryContainer: {
        marginTop: '2rem',
    },
    itineraryHeader: {
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: '1.5rem',
        paddingBottom: '1.5rem',
        borderBottom: '1px solid var(--border-color)',
    },
    shareButton: {
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.5rem',
        padding: '0.75rem 1.25rem',
        backgroundColor: 'var(--color-surface)',
        border: '1px solid var(--border-color)',
        color: 'var(--text-primary)',
        borderRadius: '12px',
        cursor: 'pointer',
        fontWeight: 500,
        transition: 'all 0.2s ease'
    },
};

const root = createRoot(document.getElementById('root')!);
const popupRoot = document.createElement('div');
popupRoot.id = 'popup-root';
document.body.appendChild(popupRoot);

root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);