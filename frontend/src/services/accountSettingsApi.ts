import { getAuthHeaders, API_BASE_URL } from './sessionApi';

// persist user pfp changes to backend
export async function saveUserPfpToBackend(userPfpUrl: string | null): Promise<void> {
	try {
		const res = await fetch(`${API_BASE_URL}/account/change_user_pfp`, {
			method: 'POST',
			headers: await getAuthHeaders(),
			body: JSON.stringify({ input: userPfpUrl ?? '' }),
		});
		if (!res.ok) {
			console.log('failed to save user pfp, status:', res.status);
		}
	} catch (error) {
		console.log(error);
		console.log('error in saving pfp');
	}
}

// persist sam's pfp changes to backend
export async function saveSamPfpToBackend(samPfpUrl: string | null): Promise<void> {
	try {
		const res = await fetch(`${API_BASE_URL}/account/change_sam_pfp`, {
			method: 'POST',
			headers: await getAuthHeaders(),
			body: JSON.stringify({ input: samPfpUrl ?? '' }),
		});
		if (!res.ok) {
			console.log('failed to save sam pfp, status:', res.status);
		}
	} catch (error) {
		console.log(error);
		console.log('error in saving sam pfp');
	}
}

// persist sam's custom name to backend
export async function saveSamNameToBackend(cleanedName: string): Promise<void> {
	try {
		const res = await fetch(`${API_BASE_URL}/account/sam_name`, {
			method: 'POST',
			headers: await getAuthHeaders(),
			body: JSON.stringify({ input: cleanedName }),
		});
		if (!res.ok) {
			console.log("failed to save sam's name, status:", res.status);
		}
	} catch (error) {
		console.log(error);
		console.log("error in changing sam's name");
	}
}

// notify backend when toggling dark/light mode
export async function toggleDarkModeOnBackend(): Promise<void> {
	try {
		const res = await fetch(`${API_BASE_URL}/account/dark_mode`, {
			method: 'GET',
			headers: await getAuthHeaders(),
		});
		if (!res.ok) {
			console.log('failed to change theme, status:', res.status);
		}
	} catch (error) {
		console.log(error);
		console.log('error in changing theme');
	}
}