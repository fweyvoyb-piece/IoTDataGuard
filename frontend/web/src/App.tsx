import { ConnectButton } from '@rainbow-me/rainbowkit';
import '@rainbow-me/rainbowkit/styles.css';
import React, { useEffect, useState } from "react";
import { getContractReadOnly, getContractWithSigner } from "./components/useContract";
import "./App.css";
import { useAccount } from 'wagmi';
import { useFhevm, useEncrypt, useDecrypt } from '../fhevm-sdk/src';

interface IoTDevice {
  id: string;
  name: string;
  encryptedValueHandle?: string;
  publicValue1: number;
  publicValue2: number;
  description: string;
  creator: string;
  timestamp: number;
  isVerified: boolean;
  decryptedValue: number;
}

interface DeviceStats {
  total: number;
  verified: number;
  averageValue: number;
  recentDevices: number;
}

const App: React.FC = () => {
  const { address, isConnected } = useAccount();
  const [loading, setLoading] = useState(true);
  const [devices, setDevices] = useState<IoTDevice[]>([]);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creatingDevice, setCreatingDevice] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{ visible: boolean; status: "pending" | "success" | "error"; message: string; }>({ 
    visible: false, 
    status: "pending" as const, 
    message: "" 
  });
  const [newDeviceData, setNewDeviceData] = useState({ name: "", value: "", description: "" });
  const [selectedDevice, setSelectedDevice] = useState<IoTDevice | null>(null);
  const [decryptedData, setDecryptedData] = useState<number | null>(null);
  const [isDecrypting, setIsDecrypting] = useState(false);
  const [contractAddress, setContractAddress] = useState("");
  const [fhevmInitializing, setFhevmInitializing] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [filterVerified, setFilterVerified] = useState(false);
  const [stats, setStats] = useState<DeviceStats>({ total: 0, verified: 0, averageValue: 0, recentDevices: 0 });

  const { status, initialize, isInitialized } = useFhevm();
  const { encrypt, isEncrypting} = useEncrypt();
  const { verifyDecryption, isDecrypting: fheIsDecrypting } = useDecrypt();

  useEffect(() => {
    const initFhevmAfterConnection = async () => {
      if (!isConnected) return;
      if (isInitialized) return;
      if (fhevmInitializing) return;
      try {
        setFhevmInitializing(true);
        await initialize();
      } catch (error) {
        console.error('Failed to initialize FHEVM:', error);
        setTransactionStatus({ 
          visible: true, 
          status: "error", 
          message: "FHEVM initialization failed" 
        });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      } finally {
        setFhevmInitializing(false);
      }
    };
    initFhevmAfterConnection();
  }, [isConnected, isInitialized, initialize, fhevmInitializing]);

  useEffect(() => {
    const loadDataAndContract = async () => {
      if (!isConnected) {
        setLoading(false);
        return;
      }
      try {
        await loadData();
        const contract = await getContractReadOnly();
        if (contract) setContractAddress(await contract.getAddress());
      } catch (error) {
        console.error('Failed to load data:', error);
      } finally {
        setLoading(false);
      }
    };
    loadDataAndContract();
  }, [isConnected]);

  const loadData = async () => {
    if (!isConnected) return;
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const businessIds = await contract.getAllBusinessIds();
      const devicesList: IoTDevice[] = [];
      for (const businessId of businessIds) {
        try {
          const businessData = await contract.getBusinessData(businessId);
          devicesList.push({
            id: businessId,
            name: businessData.name,
            publicValue1: Number(businessData.publicValue1) || 0,
            publicValue2: Number(businessData.publicValue2) || 0,
            description: businessData.description,
            creator: businessData.creator,
            timestamp: Number(businessData.timestamp),
            isVerified: businessData.isVerified,
            decryptedValue: Number(businessData.decryptedValue) || 0
          });
        } catch (e) {
          console.error('Error loading device data:', e);
        }
      }
      setDevices(devicesList);
      calculateStats(devicesList);
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Failed to load data" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setIsRefreshing(false); 
    }
  };

  const calculateStats = (deviceList: IoTDevice[]) => {
    const total = deviceList.length;
    const verified = deviceList.filter(d => d.isVerified).length;
    const avg = total > 0 ? deviceList.reduce((sum, d) => sum + d.publicValue1, 0) / total : 0;
    const recent = deviceList.filter(d => Date.now()/1000 - d.timestamp < 60 * 60 * 24 * 7).length;
    setStats({ total, verified, averageValue: avg, recentDevices: recent });
  };

  const createDevice = async () => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return; 
    }
    setCreatingDevice(true);
    setTransactionStatus({ visible: true, status: "pending", message: "Creating device with FHE encryption..." });
    try {
      const contract = await getContractWithSigner();
      if (!contract) throw new Error("Failed to get contract with signer");
      const deviceValue = parseInt(newDeviceData.value) || 0;
      const businessId = `device-${Date.now()}`;
      const encryptedResult = await encrypt(contractAddress, address, deviceValue);
      const tx = await contract.createBusinessData(
        businessId,
        newDeviceData.name,
        encryptedResult.encryptedData,
        encryptedResult.proof,
        deviceValue + 100,
        0,
        newDeviceData.description
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Waiting for transaction confirmation..." });
      await tx.wait();
      setTransactionStatus({ visible: true, status: "success", message: "Device created with FHE encryption!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      await loadData();
      setShowCreateModal(false);
      setNewDeviceData({ name: "", value: "", description: "" });
    } catch (e: any) {
      const errorMessage = e.message?.includes("user rejected transaction") 
        ? "Transaction rejected" 
        : "Creation failed: " + (e.message || "Unknown error");
      setTransactionStatus({ visible: true, status: "error", message: errorMessage });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    } finally { 
      setCreatingDevice(false); 
    }
  };

  const decryptData = async (businessId: string): Promise<number | null> => {
    if (!isConnected || !address) { 
      setTransactionStatus({ visible: true, status: "error", message: "Please connect wallet first" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    }
    setIsDecrypting(true);
    try {
      const contractRead = await getContractReadOnly();
      if (!contractRead) return null;
      const businessData = await contractRead.getBusinessData(businessId);
      if (businessData.isVerified) {
        const storedValue = Number(businessData.decryptedValue) || 0;
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data already verified on-chain" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        return storedValue;
      }
      const contractWrite = await getContractWithSigner();
      if (!contractWrite) return null;
      const encryptedValueHandle = await contractRead.getEncryptedValue(businessId);
      const result = await verifyDecryption(
        [encryptedValueHandle],
        contractAddress,
        (abiEncodedClearValues: string, decryptionProof: string) => 
          contractWrite.verifyDecryption(businessId, abiEncodedClearValues, decryptionProof)
      );
      setTransactionStatus({ visible: true, status: "pending", message: "Verifying decryption on-chain..." });
      const clearValue = result.decryptionResult.clearValues[encryptedValueHandle];
      await loadData();
      setTransactionStatus({ visible: true, status: "success", message: "Data decrypted and verified!" });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
      return Number(clearValue);
    } catch (e: any) { 
      if (e.message?.includes("Data already verified")) {
        setTransactionStatus({ 
          visible: true, 
          status: "success", 
          message: "Data is already verified on-chain" 
        });
        setTimeout(() => {
          setTransactionStatus({ visible: false, status: "pending", message: "" });
        }, 2000);
        await loadData();
        return null;
      }
      setTransactionStatus({ 
        visible: true, 
        status: "error", 
        message: "Decryption failed: " + (e.message || "Unknown error") 
      });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
      return null; 
    } finally { 
      setIsDecrypting(false); 
    }
  };

  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      const available = await contract.isAvailable();
      if (available) {
        setTransactionStatus({ visible: true, status: "success", message: "Contract is available" });
        setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 2000);
      }
    } catch (e) {
      setTransactionStatus({ visible: true, status: "error", message: "Availability check failed" });
      setTimeout(() => setTransactionStatus({ visible: false, status: "pending", message: "" }), 3000);
    }
  };

  const filteredDevices = devices.filter(device => {
    const matchesSearch = device.name.toLowerCase().includes(searchQuery.toLowerCase()) || 
                         device.description.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesFilter = !filterVerified || device.isVerified;
    return matchesSearch && matchesFilter;
  });

  if (!isConnected) {
    return (
      <div className="app-container">
        <header className="app-header">
          <div className="logo">
            <h1>IoTDataGuard 🔐</h1>
          </div>
          <div className="header-actions">
            <div className="wallet-connect-wrapper">
              <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
            </div>
          </div>
        </header>
        <div className="connection-prompt">
          <div className="connection-content">
            <div className="connection-icon">🔐</div>
            <h2>Connect Your Wallet</h2>
            <p>Connect your wallet to initialize the encrypted IoT system</p>
          </div>
        </div>
      </div>
    );
  }

  if (!isInitialized || fhevmInitializing) {
    return (
      <div className="loading-screen">
        <div className="fhe-spinner"></div>
        <p>Initializing FHE System...</p>
        <p className="loading-note">This may take a few moments</p>
      </div>
    );
  }

  if (loading) return (
    <div className="loading-screen">
      <div className="fhe-spinner"></div>
      <p>Loading encrypted IoT system...</p>
    </div>
  );

  return (
    <div className="app-container">
      <header className="app-header">
        <div className="logo">
          <h1>IoTDataGuard 🔐</h1>
          <p>IoT Device Data Encryption with FHE</p>
        </div>
        <div className="header-actions">
          <button onClick={checkAvailability} className="action-btn">Check Availability</button>
          <button onClick={() => setShowCreateModal(true)} className="create-btn">+ Add Device</button>
          <div className="wallet-connect-wrapper">
            <ConnectButton accountStatus="address" chainStatus="icon" showBalance={false}/>
          </div>
        </div>
      </header>
      <div className="main-content">
        <div className="stats-panel">
          <div className="stat-card">
            <div className="stat-icon">📱</div>
            <div className="stat-info">
              <div className="stat-value">{stats.total}</div>
              <div className="stat-label">Total Devices</div>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon">✅</div>
            <div className="stat-info">
              <div className="stat-value">{stats.verified}</div>
              <div className="stat-label">Verified Data</div>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon">📊</div>
            <div className="stat-info">
              <div className="stat-value">{stats.averageValue.toFixed(1)}</div>
              <div className="stat-label">Avg Value</div>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon">🔄</div>
            <div className="stat-info">
              <div className="stat-value">{stats.recentDevices}</div>
              <div className="stat-label">Recent (7d)</div>
            </div>
          </div>
        </div>
        <div className="content-panel">
          <div className="panel-header">
            <h2>Encrypted Device Data</h2>
            <div className="panel-controls">
              <div className="search-box">
                <input 
                  type="text" 
                  placeholder="Search devices..." 
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <label className="filter-toggle">
                <input 
                  type="checkbox" 
                  checked={filterVerified}
                  onChange={(e) => setFilterVerified(e.target.checked)}
                />
                <span>Verified Only</span>
              </label>
              <button onClick={loadData} className="refresh-btn" disabled={isRefreshing}>
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          <div className="devices-list">
            {filteredDevices.length === 0 ? (
              <div className="no-devices">
                <p>No encrypted devices found</p>
                <button className="create-btn" onClick={() => setShowCreateModal(true)}>
                  Add First Device
                </button>
              </div>
            ) : (
              filteredDevices.map((device) => (
                <div 
                  className={`device-card ${device.isVerified ? "verified" : ""} ${selectedDevice?.id === device.id ? "selected" : ""}`}
                  key={device.id}
                  onClick={() => setSelectedDevice(device)}
                >
                  <div className="device-header">
                    <div className="device-name">{device.name}</div>
                    <div className={`device-status ${device.isVerified ? "verified" : "encrypted"}`}>
                      {device.isVerified ? "✅ Verified" : "🔐 Encrypted"}
                    </div>
                  </div>
                  <div className="device-description">{device.description}</div>
                  <div className="device-meta">
                    <span>Value: {device.isVerified ? device.decryptedValue : "🔒 Encrypted"}</span>
                    <span>Created: {new Date(device.timestamp * 1000).toLocaleDateString()}</span>
                  </div>
                  <div className="device-creator">By: {device.creator.substring(0, 6)}...{device.creator.substring(38)}</div>
                </div>
              ))
            )}
          </div>
        </div>
        {selectedDevice && (
          <div className="detail-panel">
            <div className="panel-header">
              <h3>Device Details</h3>
              <button className="close-btn" onClick={() => { setSelectedDevice(null); setDecryptedData(null); }}>×</button>
            </div>
            <div className="device-details">
              <div className="detail-row">
                <span>Device ID:</span>
                <span>{selectedDevice.id}</span>
              </div>
              <div className="detail-row">
                <span>Name:</span>
                <span>{selectedDevice.name}</span>
              </div>
              <div className="detail-row">
                <span>Description:</span>
                <span>{selectedDevice.description}</span>
              </div>
              <div className="detail-row">
                <span>Creator:</span>
                <span>{selectedDevice.creator}</span>
              </div>
              <div className="detail-row">
                <span>Created:</span>
                <span>{new Date(selectedDevice.timestamp * 1000).toLocaleString()}</span>
              </div>
              <div className="detail-row">
                <span>Data Status:</span>
                <span className={`status-badge ${selectedDevice.isVerified ? "verified" : "encrypted"}`}>
                  {selectedDevice.isVerified ? "✅ On-chain Verified" : "🔐 FHE Encrypted"}
                </span>
              </div>
              <div className="detail-row">
                <span>Encrypted Value:</span>
                <span>🔒 FHE Encrypted Integer</span>
              </div>
              <div className="detail-row">
                <span>Decrypted Value:</span>
                <span>
                  {selectedDevice.isVerified 
                    ? `${selectedDevice.decryptedValue} (Verified)`
                    : decryptedData !== null 
                    ? `${decryptedData} (Local)`
                    : "Not decrypted"
                  }
                </span>
              </div>
              <div className="detail-actions">
                {!selectedDevice.isVerified && (
                  <button 
                    className={`decrypt-btn ${decryptedData !== null ? "decrypted" : ""}`}
                    onClick={async () => {
                      if (decryptedData !== null) {
                        setDecryptedData(null);
                      } else {
                        const result = await decryptData(selectedDevice.id);
                        if (result !== null) setDecryptedData(result);
                      }
                    }}
                    disabled={isDecrypting || fheIsDecrypting}
                  >
                    {isDecrypting || fheIsDecrypting 
                      ? "Decrypting..." 
                      : decryptedData !== null 
                      ? "Re-encrypt" 
                      : "Decrypt Data"
                    }
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
      {showCreateModal && (
        <div className="modal-overlay">
          <div className="create-modal">
            <div className="modal-header">
              <h3>Add IoT Device Data</h3>
              <button onClick={() => setShowCreateModal(false)} className="close-modal">×</button>
            </div>
            <div className="modal-body">
              <div className="form-group">
                <label>Device Name</label>
                <input 
                  type="text" 
                  value={newDeviceData.name}
                  onChange={(e) => setNewDeviceData({...newDeviceData, name: e.target.value})}
                  placeholder="Enter device name"
                />
              </div>
              <div className="form-group">
                <label>Sensor Value (Integer)</label>
                <input 
                  type="number" 
                  value={newDeviceData.value}
                  onChange={(e) => setNewDeviceData({...newDeviceData, value: e.target.value})}
                  placeholder="Enter integer value"
                  min="0"
                  step="1"
                />
                <div className="input-note">This value will be FHE encrypted</div>
              </div>
              <div className="form-group">
                <label>Description</label>
                <textarea 
                  value={newDeviceData.description}
                  onChange={(e) => setNewDeviceData({...newDeviceData, description: e.target.value})}
                  placeholder="Enter device description"
                  rows={3}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button onClick={() => setShowCreateModal(false)} className="cancel-btn">Cancel</button>
              <button 
                onClick={createDevice} 
                disabled={creatingDevice || isEncrypting || !newDeviceData.name || !newDeviceData.value}
                className="submit-btn"
              >
                {creatingDevice || isEncrypting ? "Encrypting..." : "Create Device"}
              </button>
            </div>
          </div>
        </div>
      )}
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="fhe-spinner"></div>}
              {transactionStatus.status === "success" && <div className="success-icon">✓</div>}
              {transactionStatus.status === "error" && <div className="error-icon">✗</div>}
            </div>
            <div className="transaction-message">{transactionStatus.message}</div>
          </div>
        </div>
      )}
    </div>
  );
};

export default App;