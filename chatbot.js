// optional text: if provided (e.g. from option chip), use it; otherwise use input value
async function sendMessage(optionText) {
    const input = document.getElementById("userInput");
    const chatBox = document.getElementById("chatBox");
    const userText = (optionText != null && optionText !== "") ? String(optionText).trim() : ((input && input.value) ? input.value.trim() : "");
    if (!userText) return;

    chatBox.innerHTML += `<div class="user-message">${escapeHtml(userText)}</div>`;
    if (input) input.value = "";
    chatBox.scrollTop = chatBox.scrollHeight;

    try {
        const response = await fetch("/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: userText })
        });

        const contentType = response.headers.get("content-type");
        if (!contentType || !contentType.includes("application/json")) {
            throw new Error("Server did not return JSON");
        }

        const data = await response.json();

        if (!data || typeof data.reply === "undefined") {
            throw new Error("Invalid reply from server");
        }

        // Text reply
        const replyText = data.reply ? escapeHtml(String(data.reply).replace(/\*\*/g, "")) : "";
        if (replyText) {
            chatBox.innerHTML += `<div class="bot-message">${replyText}</div>`;
        }

        // Car cards (replyCars from server)
        const cars = data.replyCars || (Array.isArray(data.reply) ? data.reply : null);
        if (cars && Array.isArray(cars)) {
            cars.forEach(car => {
                const name = escapeHtml(car.name || '');
                const price = escapeHtml(String(car.price != null ? car.price : ''));
                const fuel = escapeHtml(car.fuel || '');
                const seats = escapeHtml(String(car.seats != null ? car.seats : ''));
                const imgSrc = car.imageURL || car.image || "";
                const img = imgSrc ? `<img class="car-card-image" src="${escapeHtml(imgSrc)}" alt="">` : '';
                chatBox.innerHTML += `
                <div class="bot-message car-card" data-car-name="${escapeHtml(car.name || '')}" onclick="trackClick(this.getAttribute('data-car-name'))">
                    <div class="car-card-inner">
                        <div class="car-card-title">🚗 ${name}</div>
                        <div class="car-card-meta">
                            <strong>Price:</strong> ₱${price}<br>
                            <strong>Fuel:</strong> ${fuel} &nbsp; <strong>Seats:</strong> ${seats}
                        </div>
                    </div>
                    ${img}
                </div>`;
            });
        }

        // Option chips
        if (data.options && Array.isArray(data.options) && data.options.length > 0) {
            let optsHtml = '<div class="bot-options">';
            data.options.forEach(opt => {
                const safe = escapeHtml(String(opt));
                optsHtml += `<button type="button" class="chat-option-chip" data-option="${safe}" onclick="sendMessage(this.getAttribute('data-option'))">${safe}</button>`;
            });
            optsHtml += '</div>';
            chatBox.innerHTML += optsHtml;
        }
    } catch (err) {
        console.error("Chat error:", err);
        chatBox.innerHTML += `<div class="bot-message">Could not get a reply. Make sure the server is running and try again.</div>`;
    }

    chatBox.scrollTop = chatBox.scrollHeight;
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

async function trackClick(carName){
    await fetch('/chat', {
        method:'POST',
        headers:{"Content-Type":"application/json"},
        body: JSON.stringify({message:`Clicked ${carName}`})
    });
}

// Show welcome message with options when chat loads
async function loadWelcome() {
    const chatBox = document.getElementById("chatBox");
    if (!chatBox) return;
    try {
        const response = await fetch("/chat", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ message: "" })
        });
        if (!response.ok) return;
        const contentType = response.headers.get("content-type");
        if (!contentType || !contentType.includes("application/json")) return;
        const data = await response.json();
        if (data.reply) {
            chatBox.innerHTML += `<div class="bot-message">${escapeHtml(String(data.reply))}</div>`;
        }
        if (data.options && Array.isArray(data.options) && data.options.length > 0) {
            let optsHtml = '<div class="bot-options">';
            data.options.forEach(opt => {
                const safe = escapeHtml(String(opt));
                optsHtml += `<button type="button" class="chat-option-chip" data-option="${safe}" onclick="sendMessage(this.getAttribute('data-option'))">${safe}</button>`;
            });
            optsHtml += '</div>';
            chatBox.innerHTML += optsHtml;
        }
    } catch (e) {}
}

if (typeof document !== "undefined" && document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadWelcome);
} else {
    loadWelcome();
}