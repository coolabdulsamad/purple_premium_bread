import React, { useState, useEffect, useCallback } from 'react';
import axios from 'axios';
import { Form, Button, Table, Alert, Spinner, Card, Row, Col, InputGroup, Badge, Modal } from 'react-bootstrap';
import { FaPlus, FaSearch, FaTimes, FaFilter, FaRedo, FaExchangeAlt, FaHistory, FaBox, FaSort, FaSortUp, FaSortDown } from 'react-icons/fa';
import { jwtDecode } from 'jwt-decode';
import { toast } from 'react-toastify';
import CustomToast from '../components/CustomToast';

const API_BASE_URL = "https://purple-premium-bread-backend.onrender.com/api";

// Only this many rows are rendered per page — keeps the page fast with large history
const PAGE_SIZE = 50;
// Server-side pagination: rows fetched per request (the table has thousands of rows,
// so fetching everything at once froze the page)
const SERVER_PAGE_SIZE = 100;

const getUserIdFromToken = () => {
    const token = localStorage.getItem('token');
    if (token) {
        try {
            const decoded = jwtDecode(token);
            return decoded.id;
        } catch (e) {
            console.error("Failed to decode token", e);
            return null;
        }
    }
    return null;
};

const MaterialTransactions = () => {
    const [rawMaterials, setRawMaterials] = useState([]);
    const [users, setUsers] = useState([]);
    const [transactions, setTransactions] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [successMessage, setSuccessMessage] = useState('');
    const [sortConfig, setSortConfig] = useState({ key: 'transaction_date', direction: 'descending' });
    const [showRestockModal, setShowRestockModal] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    // Server pagination info returned by the backend ({ page, limit, totalCount, totalPages });
    // null = backend returned a legacy plain array
    const [serverPagination, setServerPagination] = useState(null);
    // Money accounts for the restock payment selector (money-out account)
    const [moneyAccounts, setMoneyAccounts] = useState([]);
    const [restockAccountId, setRestockAccountId] = useState('');

    const [restockFormData, setRestockFormData] = useState({
        raw_material_id: '',
        quantity_added: 0,
        unit_cost: 0.00,
        notes: '',
    });

    const [filters, setFilters] = useState({
        rawMaterialId: '',
        transactionType: '',
        startDate: '',
        endDate: '',
        recordedByUserId: '',
    });

    const transactionTypes = ['restock', 'production_use', 'waste'];

    const fetchRawMaterials = async () => {
        try {
            const response = await axios.get(`${API_BASE_URL}/raw-materials`);
            setRawMaterials(response.data);
        } catch (err) {
            console.error('Error fetching raw materials for form:', err);
            setError('Failed to load raw materials for restock form.');
            // toast.error('Failed to load raw materials');
            // toast(<CustomToast id="raw" type="error" message="Failed to load raw materials" />);
            toast(<CustomToast id={`error-material-${Date.now()}`} type="error" message="Failed to load raw materials" />, {
                toastId: 'material-error'
            });
        }
    };

    const fetchUsers = async () => {
        try {
            const response = await axios.get(`${API_BASE_URL}/users`);
            setUsers(response.data);
        } catch (err) {
            console.error('Error fetching users for filters:', err);
            // toast.error('Failed to load users');
            // toast(<CustomToast id="raw" type="error" message="Failed to load users" />);
            toast(<CustomToast id={`error-users-${Date.now()}`} type="error" message="Failed to load users" />, {
                toastId: 'users-error'
            });
        }
    };

    // Fetch active money accounts for the restock "pay from" selector
    const fetchMoneyAccounts = async () => {
        try {
            const response = await axios.get(`${API_BASE_URL}/money/accounts`, {
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
            });
            const active = (Array.isArray(response.data) ? response.data : [])
                .filter(a => a.is_active !== false);
            setMoneyAccounts(active);
            if (active.length > 0) {
                setRestockAccountId(String(active[0].id));
            }
        } catch (err) {
            // Non-fatal: restock still works, backend will pick the default account
            console.error('Error fetching money accounts:', err);
        }
    };

    // NOTE: fetches only run on page load and when the Apply button is clicked —
    // typing in the filter inputs no longer refetches the whole history each keystroke.
    const fetchTransactions = useCallback(async (overrideFilters, page = 1) => {
        setLoading(true);
        setError('');
        try {
            const activeFilters = overrideFilters || filters;
            const queryParams = new URLSearchParams({
                ...activeFilters,
                page: String(page),
                limit: String(SERVER_PAGE_SIZE),
            }).toString();
            const response = await axios.get(`${API_BASE_URL}/material-transactions?${queryParams}`);
            if (Array.isArray(response.data)) {
                // Legacy fallback: backend without pagination support
                setTransactions(response.data);
                setServerPagination(null);
            } else {
                setTransactions(response.data.transactions || []);
                setServerPagination(response.data.pagination || null);
            }
            setCurrentPage(page);
        } catch (err) {
            const errorMsg = 'Failed to load material transaction history. ' + (err.response?.data?.details || err.message);
            setError(errorMsg);
            // toast.error(errorMsg);
            // toast(<CustomToast id="raw" type="error" message={errorMsg} />);
            toast(<CustomToast id={`error-e-${Date.now()}`} type="error" message={errorMsg} />, {
                toastId: 'e-error'
            });
        } finally {
            setLoading(false);
        }
    }, [filters]);

    useEffect(() => {
        fetchRawMaterials();
        fetchUsers();
        fetchMoneyAccounts();
    }, []);

    // Initial load only — filter changes wait for the Apply button
    useEffect(() => {
        fetchTransactions();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const handleRestockChange = (e) => {
        const { name, value } = e.target;
        setRestockFormData(prev => ({
            ...prev,
            [name]: name === 'quantity_added' || name === 'unit_cost' ? parseFloat(value) : value,
        }));
    };

    // The account the restock is paid from — method is derived from the account type
    const selectedMoneyAccount = moneyAccounts.find(a => String(a.id) === String(restockAccountId));
    const restockPaymentMethod = !selectedMoneyAccount
        ? 'Cash'
        : (selectedMoneyAccount.account_type === 'BANK' ? 'Bank Transfer' : 'Cash');
    const restockTotalCost = (parseFloat(restockFormData.quantity_added) || 0) * (parseFloat(restockFormData.unit_cost) || 0);

    const handleRestockSubmit = async (e) => {
        e.preventDefault();
        setError('');
        setSuccessMessage('');

        if (!restockFormData.raw_material_id || restockFormData.quantity_added <= 0 || restockFormData.unit_cost <= 0) {
            const errorMsg = 'Please select a raw material and enter valid positive quantities and unit cost.';
            setError(errorMsg);
            // toast.error(errorMsg);
            // toast(<CustomToast id="raw" type="error" message={errorMsg} />);
            toast(<CustomToast id={`error-e-${Date.now()}`} type="error" message={errorMsg} />, {
                toastId: 'e-error'
            });
            return;
        }

        try {
            const payload = {
                ...restockFormData,
                payment_method: restockPaymentMethod,
                money_account_id: restockAccountId ? Number(restockAccountId) : null,
            };
            const response = await axios.post(`${API_BASE_URL}/material-transactions/restock`, payload, {
                headers: { Authorization: `Bearer ${localStorage.getItem('token')}` }
            });
            const successMsg = `Restock of "${response.data.rawMaterial.name}" successful! New stock: ${response.data.rawMaterial.current_stock} ${response.data.rawMaterial.unit}. Money out recorded on the Money page.`;
            setSuccessMessage(successMsg);
            // toast.success(successMsg);
            // toast(<CustomToast id="raw" type="success" message={successMsg} />);
            toast(<CustomToast id={`success-s-${Date.now()}`} type="success" message={successMsg} />, {
                toastId: 's-success'
            });
            fetchTransactions();
            fetchRawMaterials();
            resetRestockForm();
            setShowRestockModal(false);
        } catch (err) {
            const errorMsg = 'Failed to record restock. ' + (err.response?.data?.details || err.message);
            setError(errorMsg);
            // toast.error(errorMsg);
            // toast(<CustomToast id="raw" type="error" message={errorMsg} />);
            toast(<CustomToast id={`error-e-${Date.now()}`} type="error" message={errorMsg} />, {
                toastId: 'e-error'
            });
        }
    };

    const resetRestockForm = () => {
        setRestockFormData({
            raw_material_id: '',
            quantity_added: 0,
            unit_cost: 0.00,
            notes: '',
        });
    };

    const handleFilterChange = (e) => {
        const { name, value } = e.target;
        setFilters(prev => ({ ...prev, [name]: value }));
    };

    const handleClearFilters = () => {
        const cleared = {
            rawMaterialId: '',
            transactionType: '',
            startDate: '',
            endDate: '',
            recordedByUserId: '',
        };
        setFilters(cleared);
        fetchTransactions(cleared);
        // toast.info('Filters cleared');
        // toast(<CustomToast id="raw" type="info" message="Filters cleared" />);
        toast(<CustomToast id={`info-filter-${Date.now()}`} type="info" message="Filters cleared" />, {
            toastId: 'filter-info'
        });
    };

    const formatTransactionType = (type) => {
        return type.replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase());
    };

    const getTransactionBadgeVariant = (type) => {
        switch (type) {
            case 'restock': return 'success';
            case 'production_use': return 'primary';
            case 'waste': return 'danger';
            default: return 'secondary';
        }
    };

    const handleSort = (key) => {
        let direction = 'ascending';
        if (sortConfig.key === key && sortConfig.direction === 'ascending') {
            direction = 'descending';
        }
        setSortConfig({ key, direction });
    };

    const getSortIcon = (key) => {
        if (sortConfig.key !== key) return <FaSort />;
        return sortConfig.direction === 'ascending' ? <FaSortUp /> : <FaSortDown />;
    };

    const sortedTransactions = [...transactions].sort((a, b) => {
        if (a[sortConfig.key] < b[sortConfig.key]) {
            return sortConfig.direction === 'ascending' ? -1 : 1;
        }
        if (a[sortConfig.key] > b[sortConfig.key]) {
            return sortConfig.direction === 'ascending' ? 1 : -1;
        }
        return 0;
    });

    // Paginate so thousands of rows never render at once (prevents page freeze).
    // With server pagination the backend already returns just one page of rows;
    // the legacy array fallback still slices client-side.
    const useServerPaging = serverPagination !== null;
    const rowsPerPage = useServerPaging ? (serverPagination.limit || SERVER_PAGE_SIZE) : PAGE_SIZE;
    const totalPages = useServerPaging
        ? Math.max(1, serverPagination.totalPages || 1)
        : Math.max(1, Math.ceil(sortedTransactions.length / PAGE_SIZE));
    const safePage = Math.min(currentPage, totalPages);
    const paginatedTransactions = useServerPaging
        ? sortedTransactions
        : sortedTransactions.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
    const totalCount = useServerPaging
        ? (serverPagination.totalCount ?? transactions.length)
        : transactions.length;

    const handlePageChange = (newPage) => {
        if (useServerPaging) {
            // Fetch the requested page from the server (filters stay the same)
            fetchTransactions(null, newPage);
        } else {
            setCurrentPage(newPage);
        }
    };

    return (
        <div className="material-transactions-container">
            <div className="section-header">
                <FaExchangeAlt className="section-icon" />
                <h2>Material Transactions</h2>
            </div>

            {error && <Alert variant="danger" className="alert-message">{error}</Alert>}
            {successMessage && <Alert variant="success" className="alert-message">{successMessage}</Alert>}

            {/* Restock action — opens the form in a popout modal */}
            <div className="page-actions-bar" style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '1rem' }}>
                <Button variant="outline-primary" onClick={() => setShowRestockModal(true)}>
                    <FaPlus className="me-1" /> Record New Restock
                </Button>
            </div>

            {/* Record Restock Modal */}
            <Modal show={showRestockModal} onHide={() => setShowRestockModal(false)} centered size="lg">
                <Modal.Header closeButton className="form-card-header">
                    <Modal.Title>
                        <FaPlus className="me-2" />
                        Record New Restock
                    </Modal.Title>
                </Modal.Header>
                <Modal.Body>
                    <Form onSubmit={handleRestockSubmit}>
                        <Row className="g-3">
                            <Col md={12} lg={3}>
                                <Form.Group>
                                    <Form.Label>Raw Material *</Form.Label>
                                    <Form.Control
                                        as="select"
                                        name="raw_material_id"
                                        value={restockFormData.raw_material_id}
                                        onChange={handleRestockChange}
                                        required
                                        className="full-width-input"
                                    >
                                        <option value="">-- Select Raw Material --</option>
                                        {rawMaterials.map(rm => (
                                            <option key={rm.id} value={rm.id}>
                                                {rm.name} ({rm.unit}) - Stock: {rm.current_stock}
                                            </option>
                                        ))}
                                    </Form.Control>
                                </Form.Group>
                            </Col>
                            <Col md={12} lg={3}>
                                <Form.Group>
                                    <Form.Label>Quantity Added *</Form.Label>
                                    <Form.Control
                                        type="number"
                                        name="quantity_added"
                                        value={restockFormData.quantity_added}
                                        onChange={handleRestockChange}
                                        min="0.01"
                                        step="0.01"
                                        required
                                        className="full-width-input"
                                        placeholder="Enter quantity"
                                    />
                                </Form.Group>
                            </Col>
                            <Col md={12} lg={3}>
                                <Form.Group>
                                    <Form.Label>Unit Cost (₦) *</Form.Label>
                                    <Form.Control
                                        type="number"
                                        name="unit_cost"
                                        value={restockFormData.unit_cost}
                                        onChange={handleRestockChange}
                                        min="0.01"
                                        step="0.01"
                                        required
                                        className="full-width-input"
                                        placeholder="Enter unit cost"
                                    />
                                </Form.Group>
                            </Col>
                            <Col md={12} lg={3}>
                                <Form.Group>
                                    <Form.Label>Pay From (Money Account)</Form.Label>
                                    <Form.Control
                                        as="select"
                                        name="money_account_id"
                                        value={restockAccountId}
                                        onChange={(e) => setRestockAccountId(e.target.value)}
                                        className="full-width-input"
                                    >
                                        {moneyAccounts.length === 0 && <option value="">Default account</option>}
                                        {moneyAccounts.map(acc => (
                                            <option key={acc.id} value={acc.id}>
                                                {acc.name} ({acc.account_type === 'BANK' ? 'Bank Transfer' : 'Cash'})
                                            </option>
                                        ))}
                                    </Form.Control>
                                </Form.Group>
                            </Col>
                            {restockTotalCost > 0 && (
                                <Col md={12}>
                                    <Alert variant="info" className="mb-0 py-2">
                                        Total cost: <strong>₦{restockTotalCost.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                                        {' '}— recorded as money out ({restockPaymentMethod}{selectedMoneyAccount ? ` from ${selectedMoneyAccount.name}` : ''}) and shown on the Money page.
                                    </Alert>
                                </Col>
                            )}
                            <Col md={12}>
                                <Form.Group>
                                    <Form.Label>Notes (Optional)</Form.Label>
                                    <Form.Control
                                        as="textarea"
                                        name="notes"
                                        value={restockFormData.notes}
                                        onChange={handleRestockChange}
                                        rows="3"
                                        className="full-width-input"
                                        placeholder="Additional notes about this restock"
                                    />
                                </Form.Group>
                            </Col>
                        </Row>
                        <div className="form-actions">
                            <Button variant="outline-secondary" className="me-2" onClick={() => setShowRestockModal(false)}>
                                <FaTimes className="me-1" /> Cancel
                            </Button>
                            <Button variant="outline-primary" type="submit">
                                <FaPlus className="me-1" /> Record Restock
                            </Button>
                        </div>
                    </Form>
                </Modal.Body>
            </Modal>

            {/* Transaction History Filters */}
            <Card className="filter-card">
                <Card.Header className="filter-card-header">
                    <h3>
                        <FaFilter className="me-2" />
                        Filter Transaction History
                    </h3>
                    <Button variant="outline-secondary" size="sm" onClick={handleClearFilters}>
                        <FaRedo className="me-1" /> Clear Filters
                    </Button>
                </Card.Header>
                <Card.Body>
                    <Row className="g-3 align-items-end">
                        <Col md={12} lg={3}>
                            <Form.Group>
                                <Form.Label>Raw Material</Form.Label>
                                <Form.Control
                                    as="select"
                                    name="rawMaterialId"
                                    value={filters.rawMaterialId}
                                    onChange={handleFilterChange}
                                    className="full-width-input"
                                >
                                    <option value="">All Raw Materials</option>
                                    {rawMaterials.map(rm => (
                                        <option key={rm.id} value={rm.id}>{rm.name}</option>
                                    ))}
                                </Form.Control>
                            </Form.Group>
                        </Col>
                        <Col md={12} lg={2}>
                            <Form.Group>
                                <Form.Label>Type</Form.Label>
                                <Form.Control
                                    as="select"
                                    name="transactionType"
                                    value={filters.transactionType}
                                    onChange={handleFilterChange}
                                    className="full-width-input"
                                >
                                    <option value="">All Types</option>
                                    {transactionTypes.map(type => (
                                        <option key={type} value={type}>
                                            {formatTransactionType(type)}
                                        </option>
                                    ))}
                                </Form.Control>
                            </Form.Group>
                        </Col>
                        <Col md={12} lg={2}>
                            <Form.Group>
                                <Form.Label>Recorded By</Form.Label>
                                <Form.Control
                                    as="select"
                                    name="recordedByUserId"
                                    value={filters.recordedByUserId}
                                    onChange={handleFilterChange}
                                    className="full-width-input"
                                >
                                    <option value="">All Users</option>
                                    {users.map(user => (
                                        <option key={user.id} value={user.id}>{user.fullname}</option>
                                    ))}
                                </Form.Control>
                            </Form.Group>
                        </Col>
                        <Col md={12} lg={2}>
                            <Form.Group>
                                <Form.Label>Start Date</Form.Label>
                                <Form.Control
                                    type="date"
                                    name="startDate"
                                    value={filters.startDate}
                                    onChange={handleFilterChange}
                                    className="full-width-input"
                                />
                            </Form.Group>
                        </Col>
                        <Col md={12} lg={2}>
                            <Form.Group>
                                <Form.Label>End Date</Form.Label>
                                <Form.Control
                                    type="date"
                                    name="endDate"
                                    value={filters.endDate}
                                    onChange={handleFilterChange}
                                    className="full-width-input"
                                />
                            </Form.Group>
                        </Col>
                        <Col md={12} lg={1}>
                            <Button
                                variant="outline-primary"
                                onClick={() => fetchTransactions()}
                                className="w-100 filter-apply-btn"
                            >
                                <FaSearch className="me-1" /> Apply
                            </Button>
                        </Col>
                    </Row>
                </Card.Body>
            </Card>

            {/* Material Transactions History Table */}
            <Card className="transactions-table-card">
                <Card.Header className="table-card-header">
                    <h3>
                        <FaHistory className="me-2" />
                        Transaction History
                    </h3>
                    <Badge bg="secondary" pill>
                        {totalCount} transactions
                    </Badge>
                </Card.Header>
                <Card.Body>
                    {loading ? (
                        <div className="loading-container">
                            <Spinner animation="border" variant="primary" />
                            <p>Loading transactions...</p>
                        </div>
                    ) : transactions.length === 0 ? (
                        <div className="empty-state">
                            <FaBox size={48} />
                            <h4>No transactions found</h4>
                            <p>Try adjusting your filters or record a new transaction</p>
                        </div>
                    ) : (
                        <div className="table-responsive-wide">
                            <Table hover className="transactions-table">
                                <thead>
                                    <tr>
                                        <th className="serial-number">S/N</th>
                                        <th className="sortable" onClick={() => handleSort('id')}>
                                            <div className="th-content">
                                                ID {getSortIcon('id')}
                                            </div>
                                        </th>
                                        <th className="sortable" onClick={() => handleSort('transaction_date')}>
                                            <div className="th-content">
                                                Date {getSortIcon('transaction_date')}
                                            </div>
                                        </th>
                                        <th>Raw Material</th>
                                        <th>Type</th>
                                        <th className="sortable" onClick={() => handleSort('quantity_change')}>
                                            <div className="th-content">
                                                Qty Change {getSortIcon('quantity_change')}
                                            </div>
                                        </th>
                                        <th className="sortable" onClick={() => handleSort('unit_cost')}>
                                            <div className="th-content">
                                                Unit Cost (₦) {getSortIcon('unit_cost')}
                                            </div>
                                        </th>
                                        <th>Total Cost (₦)</th>
                                        <th>Recorded By</th>
                                        <th>Notes</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {paginatedTransactions.map((transaction, index) => (
                                        <tr key={transaction.id}>
                                            <td className="fw-bold serial-number">{(safePage - 1) * rowsPerPage + index + 1}</td>
                                            <td className="fw-bold transaction-id">#{transaction.id}</td>
                                            <td className="transaction-date">
                                                {new Date(transaction.transaction_date).toLocaleDateString()}
                                                <br />
                                                <small className="text-muted">
                                                    {new Date(transaction.transaction_date).toLocaleTimeString()}
                                                </small>
                                            </td>
                                            <td className="material-name">
                                                {transaction.raw_material_name}
                                                <br />
                                                <small className="text-muted">
                                                    ({transaction.raw_material_unit})
                                                </small>
                                            </td>
                                            <td>
                                                <Badge
                                                    bg={getTransactionBadgeVariant(transaction.transaction_type)}
                                                    className="transaction-type-badge"
                                                >
                                                    {formatTransactionType(transaction.transaction_type)}
                                                </Badge>
                                            </td>
                                            <td className={
                                                transaction.transaction_type === 'restock'
                                                    ? 'text-success fw-bold quantity-change'
                                                    : 'text-danger fw-bold quantity-change'
                                            }>
                                                {transaction.transaction_type === 'restock' ? '+' : '-'}
                                                {Number(transaction.quantity_change).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </td>
                                            <td className="unit-cost">
                                                ₦{Number(transaction.unit_cost).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </td>
                                            <td className="total-cost fw-bold">
                                                ₦{(Number(transaction.quantity_change) * Number(transaction.unit_cost)).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                            </td>
                                            <td className="recorded-by">
                                                {transaction.recorded_by_user_name || 'N/A'}
                                            </td>
                                            <td className="transaction-notes">
                                                {transaction.notes || (
                                                    <span className="text-muted">No notes</span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </Table>
                            {totalPages > 1 && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
                                    <Button
                                        variant="outline-secondary"
                                        size="sm"
                                        disabled={safePage <= 1}
                                        onClick={() => handlePageChange(safePage - 1)}
                                    >
                                        Previous
                                    </Button>
                                    <span style={{ fontSize: 13, color: '#6b7280' }}>
                                        Page {safePage} of {totalPages} ({totalCount} transactions)
                                    </span>
                                    <Button
                                        variant="outline-secondary"
                                        size="sm"
                                        disabled={safePage >= totalPages}
                                        onClick={() => handlePageChange(safePage + 1)}
                                    >
                                        Next
                                    </Button>
                                </div>
                            )}
                        </div>
                    )}
                </Card.Body>
            </Card>
        </div>
    );
};

export default MaterialTransactions;
